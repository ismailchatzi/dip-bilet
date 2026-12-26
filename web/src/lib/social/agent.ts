/**
 * Sosyal medya ajanı (VPS betikleri çağırır):
 * - Fırsat taslağı: Çarşamba / Cuma / Pazar. Vitrindeki güncel İstanbul kartlarından en dibe yakın
 *   ve mevsime en uygun olanı seçer, fiyatı Aviasales'ten teyit eder (Scrappa'ya dokunmaz), görsel + metin üretir.
 * - Tanıtım taslağı: diğer günler. Takvime bakar (bayram, yarıyıl, yaz…), "şimdi iyi bir an mı"
 *   kararını verir; en az 5, en çok 14 günde bir.
 * Taslak mailine "şu dönemdeyiz, taslağa bak" notu ve onay düğmeleri gider; onaylanmayan 20:00'de silinir.
 */
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  dealCityName,
  dealCityTitle,
  dealDestAirport,
  dealDateChoices,
  dealDestCode,
  tripcomCity,
  dealHub,
  dealOutOrigin,
  dealWithinStopLimit,
  displayDealPrice,
  isDomesticDeal,
  isUnverifiedOneWaySum,
  vitrinHeroDeals,
} from "@/lib/deal-display";
import { destPhotoCatalog, destPhotoSets } from "@/lib/destination-photos";
import { sendEmail } from "@/lib/email";
import { readScanBoard } from "@/lib/scan/board";
import { isLiveDeal } from "@/lib/scan/deal-archive";
import { hubKey } from "@/lib/scan/hubs";
import type { Deal } from "@/lib/types";
import { geminiJson, geminiText } from "@/lib/social/gemini";
import { loadPhoto, renderPostImage } from "@/lib/social/render";
import { calendarContext, trDateLong, upcomingEvents } from "@/lib/social/season";
import {
  ensureSocialBucket,
  loadDraft,
  readHistory,
  saveDraft,
  signedImageUrls,
  turkeyToday,
  uploadDraftImage,
  type SocialDraft,
} from "@/lib/social/store";
import { verifyDealPrice, verifyViaBrowser } from "@/lib/social/verify";

const SITE = "https://dipbilet.com";
export const DEAL_WEEKDAYS = new Set([0, 3, 5]); // Pazar, Çarşamba, Cuma
const MIN_LEAD_DAYS = 10;
const REPEAT_CITY_DAYS = 45;
const PROMO_MIN_GAP_DAYS = 5;
const PROMO_MAX_GAP_DAYS = 14;

export type AgentLog = (msg: string) => void;

function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

function tag(s: string) {
  return "#" + s.replace(/[^\p{L}\p{N}]+/gu, "");
}

/** Şehir metni: fiyat / tarih / link / hashtag sızmasın (kart bilgisi üyelere kalır). */
function cleanSentences(text: string, opts: { maxLen?: number; allowNumbers?: boolean } = {}) {
  const t = text.replace(/\s+/g, " ").replace(/^["“]|["”]$/g, "").trim();
  if (!t || t.length > (opts.maxLen ?? 420)) return null;
  if (/[#$€]|https?:|www\./i.test(t)) return null;
  if (!opts.allowNumbers && /\d{3,}/.test(t)) return null;
  return t;
}

export function dealCaption(input: {
  city: string;
  price: number;
  nonstop: boolean;
  blurb: string;
  code: string;
  country?: string;
}) {
  const head = `dipbilet ${input.city} $${input.price} — gidiş-dönüş${input.nonstop ? ", aktarmasız" : ""}.`;
  const tags = ["#DipBilet", tag(input.city), "#UcuzUçakBileti", "#Fırsat", input.country ? tag(input.country) : ""]
    .filter(Boolean)
    .join(" ");
  return [
    head,
    input.blurb,
    "Tarihleri ve bileti görmek için ücretsiz üye ol — Dip Bilet'i tamamen ücretsiz kullan.",
    `dipbilet.com/f/${input.code.toLowerCase()}`,
    tags,
  ].join("\n\n");
}

type Candidate = {
  deal: Deal;
  code: string;
  city: string;
  country: string;
  price: number;
  ratio: number;
  nonstop: boolean;
};

async function dealCandidates(admin: SupabaseClient, todayIso: string): Promise<Candidate[]> {
  const board = (await readScanBoard(admin)).deals;
  const live = vitrinHeroDeals(
    (board?.deals ?? []).filter((d) => isLiveDeal(d) && dealWithinStopLimit(d) && !isUnverifiedOneWaySum(d)),
  );
  const lows = new Map<string, Deal>();
  for (const d of board?.cityLows ?? []) lows.set(hubKey(dealHub(d), dealDestCode(d)), d);
  const history = await readHistory(admin);
  const recent = new Set(
    history
      .filter((h) => h.destCode && daysBetween(h.postDate, todayIso) < REPEAT_CITY_DAYS)
      .map((h) => h.destCode!),
  );
  const out: Candidate[] = [];
  for (const d of live) {
    const code = dealDestCode(d);
    if (dealHub(d) !== "IST" || isDomesticDeal(d)) continue;
    if (recent.has(code)) continue;
    if (!d.outboundDate || daysBetween(todayIso, d.outboundDate) < MIN_LEAD_DAYS) continue;
    if (destPhotoSets(code).length === 0) continue;
    const low = lows.get(hubKey("IST", code));
    const ratio = low && low.price > 0 ? d.price / low.price : 1.2;
    if (ratio > 1.15) continue;
    const title = dealCityTitle(d);
    out.push({
      deal: d,
      code,
      city: dealCityName(d),
      country: title.includes(",") ? title.split(",").pop()!.trim() : d.country?.trim() ?? "",
      price: displayDealPrice(d.price),
      ratio,
      nonstop: (d.stops ?? 1) === 0,
    });
  }
  return out.sort((a, b) => a.ratio - b.ratio).slice(0, 20);
}

/** Gemini en dibe yakın adaylar arasından mevsime en uygun sırayı versin. */
async function rankSeasonal(cands: Candidate[], todayIso: string, log: AgentLog) {
  if (cands.length <= 1) return { order: cands, why: new Map<string, string>() };
  const list = cands.map((c) => ({
    code: c.code,
    sehir: `${c.city}${c.country ? `, ${c.country}` : ""}`,
    fiyatUsd: c.price,
    aktarmasiz: c.nonstop,
    gidis: c.deal.outboundDate,
    donus: c.deal.returnDate,
    enDibeOran: Number(c.ratio.toFixed(2)),
  }));
  const prompt = `Sen Dip Bilet'in (ucuz uçak bileti sitesi, İstanbul kalkışlı) sosyal medya editörüsün.
Bugün ${trDateLong(todayIso)}. Instagram/X için bugün paylaşılacak TEK fırsatı seçeceğiz.
Adaylar (enDibeOran 1.00 = şehrin şimdiye kadarki en dip fiyatı; düşük = daha iyi):
${JSON.stringify(list, null, 1)}

Yaklaşan Türkiye takvimi:
${calendarContext(todayIso)}

Seçim ölçütü: fiyat dibe yakın olsun VE seyahat tarihindeki mevsim o şehri çekici kılsın
(ör. kışın yılbaşı pazarı / kar şehirleri, ilkbahar sonu-yaz deniz şehirleri, sakura zamanı Japonya, bayram tatiline denk gelen tarihler).
Türk takipçinin "hemen bakayım" diyeceği, bilinen ve fotojenik şehirleri öne al. Aktarmasız artı puan.
Yalnız JSON döndür: {"order": ["KOD", "KOD", "KOD"], "why": {"KOD": "tek cümle Türkçe neden"}}`;
  try {
    const res = await geminiJson<{ order?: string[]; why?: Record<string, string> }>(prompt, 0.4);
    const byCode = new Map(cands.map((c) => [c.code, c]));
    const ordered = (res.order ?? []).map((k) => byCode.get(String(k).toUpperCase())).filter(Boolean) as Candidate[];
    const rest = cands.filter((c) => !ordered.includes(c));
    return { order: [...ordered, ...rest], why: new Map(Object.entries(res.why ?? {})) };
  } catch (err) {
    log(`mevsim sıralaması yapılamadı (${(err as Error).message}) — en dip oran sırası`);
    return { order: cands, why: new Map<string, string>() };
  }
}

async function cityBlurb(c: Candidate, todayIso: string, log: AgentLog) {
  const prompt = `Dip Bilet (ucuz uçak bileti sitesi) sosyal medya gönderisi için Türkçe metin yaz.
Şehir: ${c.city}${c.country ? ` (${c.country})` : ""}. Bugün: ${trDateLong(todayIso)}. Uçuş: ${trDateLong(c.deal.outboundDate!)} – ${trDateLong(c.deal.returnDate ?? c.deal.outboundDate!)}.
Kurallar: Tam olarak 2 cümle. Şehri güzelle ve uçuş tarihindeki mevsime gerçekten uyan bir şey söyle
(deniz, festival, kar, yılbaşı pazarı, bahar çiçekleri, sonbahar renkleri… hangisi doğruysa; uymayanı uydurma).
Samimi, "sen" diye hitap et, abartısız, akıcı. Bir somut yer/lezzet adı geçebilir.
Emoji yok, fiyat yok, tarih ve rakam yok, hashtag yok, link yok. Sadece 2 cümleyi yaz.`;
  for (let i = 0; i < 2; i++) {
    try {
      const t = cleanSentences(await geminiText(prompt, { temperature: 0.9 }));
      if (t) return t;
    } catch (err) {
      log(`metin üretilemedi (${(err as Error).message})`);
      break;
    }
  }
  return `${c.city} kısa bir kaçamak için bile insanı içine çeken bir şehir. Sokaklarında kaybol, tadına bak, fotoğraflarını biriktir.`;
}

async function renderOptions(
  admin: SupabaseClient,
  id: string,
  photos: string[],
  text: { title: string; lines: string[]; big: string },
  log: AgentLog,
) {
  const paths: string[] = [];
  const used: string[] = [];
  let n = 0;
  for (const src of photos.slice(0, 3)) {
    try {
      const jpg = await renderPostImage({ photo: await loadPhoto(src), ...text });
      n += 1;
      paths.push(await uploadDraftImage(admin, id, n, jpg));
      used.push(src);
    } catch (err) {
      log(`görsel üretilemedi ${src}: ${(err as Error).message}`);
    }
  }
  // art.photos görsel sırasıyla aynı kalsın (seçilen görselin fotoğrafı = photos[chosen-1])
  photos.splice(0, photos.length, ...used);
  return paths;
}

// ---------------------------------------------------------------------------
// Fırsat taslağı

export async function buildDealDraft(
  admin: SupabaseClient,
  opts: { log: AgentLog; force?: boolean; noMail?: boolean; mailTo?: string },
): Promise<{ status: "created" | "exists" | "not-today" | "none"; draft?: SocialDraft }> {
  const { log } = opts;
  const today = turkeyToday();
  if (!opts.force && !DEAL_WEEKDAYS.has(today.weekday)) return { status: "not-today" };
  await ensureSocialBucket(admin);
  const id = `${today.iso}-deal`;
  const existing = await loadDraft(admin, id);
  if (existing) return { status: "exists", draft: existing };

  const cands = await dealCandidates(admin, today.iso);
  log(`aday ${cands.length}: ${cands.map((c) => `${c.code} $${c.price} (${c.ratio.toFixed(2)})`).join(", ")}`);
  if (cands.length === 0) return { status: "none" };
  const { order, why } = await rankSeasonal(cands, today.iso, log);
  log(`mevsim sırası: ${order.slice(0, 5).map((c) => c.code).join(" > ")}`);

  let chosen: Candidate | null = null;
  let verifiedUsd: number | null = null;
  let verifiedDates = "";
  let verifiedBy = "Aviasales";
  let browserTries = 0;
  for (const c of order.slice(0, 12)) {
    // Kartın tüm tarih seçenekleri (en ucuzdan); birinde Aviasales kart fiyatını tutarsa yeter.
    const minOut = new Date(Date.parse(`${today.iso}T12:00:00Z`) + 3 * 86_400_000).toISOString().slice(0, 10);
    const choices = dealDateChoices(c.deal)
      .filter((d) => d.outboundDate >= minOut)
      .sort((a, b) => a.price - b.price)
      .slice(0, 10);
    const reasons: string[] = [];
    for (const d of choices) {
      const v = await verifyDealPrice({
        origin: d.origin ?? dealOutOrigin(c.deal),
        airport: d.destAirport ?? dealDestAirport(c.deal),
        out: d.outboundDate,
        ret: d.returnDate,
        shownUsd: c.price,
      });
      if (v.status === "ok") {
        verifiedUsd = v.aviasalesUsd;
        verifiedDates = `${d.outboundDate}→${d.returnDate}`;
        break;
      }
      reasons.push(v.aviasalesUsd != null ? `$${v.aviasalesUsd}` : "veri yok");
    }
    // Aviasales servisinde tutmadıysa: ilk 5 adayda en ucuz 2 tarihi Trip.com + Kiwi sayfasından oku.
    if (verifiedUsd == null && browserTries < 5) {
      browserTries += 1;
      for (const d of choices.slice(0, 2)) {
        const origin = d.origin ?? dealOutOrigin(c.deal);
        const airport = d.destAirport ?? dealDestAirport(c.deal);
        const b = await verifyViaBrowser({
          origin,
          airport,
          out: d.outboundDate,
          ret: d.returnDate,
          shownUsd: c.price,
          tripFrom: tripcomCity(origin),
          tripTo: tripcomCity(airport),
        });
        if (!b) break; // bu makinede tarayıcı yok
        if (b.status === "ok") {
          verifiedUsd = b.usd;
          verifiedBy = b.site;
          verifiedDates = `${d.outboundDate}→${d.returnDate}`;
          break;
        }
        reasons.push(`tarayıcı ${d.outboundDate}: Trip ${b.seen.trip ?? "-"} / Kiwi ${b.seen.kiwi ?? "-"}`);
      }
    }
    if (verifiedUsd == null) {
      log(`${c.code} $${c.price}: ${choices.length} tarihin hiçbirinde tutmadı (${reasons.join(", ")}) — sıradaki`);
      continue;
    }
    log(`${c.code} $${c.price}: ${verifiedBy} $${verifiedUsd} (${verifiedDates}) — tuttu`);
    chosen = c;
    break;
  }
  if (!chosen) {
    log("fiyatı teyit edilen fırsat yok — bugün fırsat taslağı yok");
    return { status: "none" };
  }
  const verifyNote = `Fiyatı az önce ${verifiedBy} üzerinden kontrol ettim: ${trDateLong(verifiedDates.split("→")[0]!)} gidiş, ${trDateLong(verifiedDates.split("→")[1]!)} dönüş için $${verifiedUsd} görünüyor.`;

  const blurb = await cityBlurb(chosen, today.iso, log);
  const caption = dealCaption({
    city: chosen.city,
    price: chosen.price,
    nonstop: chosen.nonstop,
    blurb,
    code: chosen.code,
    country: chosen.country,
  });
  const photos = destPhotoSets(chosen.code).map((p) => p.full).slice(0, 3);
  const art = {
    photos,
    title: `İSTANBUL-${chosen.city}`,
    lines: chosen.nonstop ? ["GİDİŞ DÖNÜŞ", "AKTARMASIZ"] : ["GİDİŞ DÖNÜŞ"],
    big: `$${chosen.price}`,
  };
  const images = await renderOptions(admin, id, photos, art, log);
  if (images.length === 0) throw new Error("hiç görsel üretilemedi");

  const lowNote =
    chosen.ratio <= 1.005
      ? "Bu, şehrin şimdiye kadar gördüğümüz en dip fiyatı."
      : `Şehrin en dip fiyatına çok yakın (yalnızca %${Math.round((chosen.ratio - 1) * 100)} üstünde).`;
  const reason = [
    `Bugün ${trDateLong(today.iso)}. Vitrinden ${chosen.city} fırsatını seçtim: $${chosen.price}, gidiş-dönüş${chosen.nonstop ? ", aktarmasız" : ""}.`,
    lowNote,
    why.get(chosen.code) ?? "",
    verifyNote,
  ]
    .filter(Boolean)
    .join(" ");

  const draft: SocialDraft = {
    id,
    kind: "deal",
    postDate: today.iso,
    createdAt: new Date().toISOString(),
    status: "pending",
    token: randomBytes(18).toString("hex"),
    reason,
    caption,
    images,
    art,
    deal: {
      id: chosen.deal.id,
      destCode: chosen.code,
      city: chosen.city,
      priceUsd: chosen.price,
      nonstop: chosen.nonstop,
      outboundDate: chosen.deal.outboundDate,
      returnDate: chosen.deal.returnDate,
      verifiedUsd,
    },
  };
  await saveDraft(admin, draft);
  if (!opts.noMail) await mailDraft(admin, draft, opts.mailTo, log);
  return { status: "created", draft };
}

// ---------------------------------------------------------------------------
// Tanıtım taslağı

type PromoPlan = {
  post?: boolean;
  theme?: string;
  whyNow?: string;
  headline?: string;
  body?: string;
  pitch?: string;
  hashtags?: string[];
  photoCodes?: string[];
};

export async function buildPromoDraft(
  admin: SupabaseClient,
  opts: { log: AgentLog; force?: boolean; noMail?: boolean; mailTo?: string },
): Promise<{ status: "created" | "exists" | "not-today" | "skip" | "none"; draft?: SocialDraft }> {
  const { log } = opts;
  const today = turkeyToday();
  if (!opts.force && DEAL_WEEKDAYS.has(today.weekday)) return { status: "not-today" };
  await ensureSocialBucket(admin);
  const id = `${today.iso}-promo`;
  const existing = await loadDraft(admin, id);
  if (existing) return { status: "exists", draft: existing };

  const history = await readHistory(admin);
  const promos = history.filter((h) => h.kind === "promo").sort((a, b) => a.postDate.localeCompare(b.postDate));
  const last = promos.at(-1);
  const gap = last ? daysBetween(last.postDate, today.iso) : 999;
  if (!opts.force && gap < PROMO_MIN_GAP_DAYS) {
    log(`son tanıtım ${gap} gün önce — bugün yok`);
    return { status: "skip" };
  }
  const mustPost = opts.force || gap >= PROMO_MAX_GAP_DAYS;
  const catalog = destPhotoCatalog();
  const recentThemes = promos.slice(-5).map((p) => `${p.postDate}: ${p.theme}`).join("\n") || "yok";

  const prompt = `Sen Dip Bilet'in sosyal medya editörüsün. Dip Bilet: İstanbul ve Ankara kalkışlı dip fiyatlı uçak biletlerini her gün tarayan,
fırsatı yakalayınca üyelerine bildiren TAMAMEN ÜCRETSİZ bir site/uygulama (dipbilet.com).
Bugün ${trDateLong(today.iso)}.
Yaklaşan Türkiye takvimi:
${calendarContext(today.iso)}
Son tanıtım gönderileri:
${recentThemes}

Görev: Vitrindeki tek bir fırsattan bağımsız, siteyi tanıtan ve insanları bilet almaya teşvik eden bir gönderi.
${mustPost ? "Bugün mutlaka bir gönderi hazırla (post=true)." : "Bugün satış potansiyeli yüksek bir an mı? (ör. bayrama 4–8 hafta kala bilet alma zamanı, yarıyıl tatili yaklaşırken, yaz tatili planlama dönemi, uzun hafta sonu). Değilse post=false de."}
Son temaları tekrar etme.
Görselin üstüne yazı yazılmayacak, sadece fotoğraf olacak. Fotoğraf için yalnız bu listeden 3 şehir kodu seç (temaya / bölgeye uyan, fotojenik): ${catalog.map((c) => `${c.code}=${c.name}`).join(", ")}

Yalnız JSON döndür:
{"post": true/false,
 "theme": "kısa tema adı",
 "whyNow": "Bana (site sahibine) 1–2 cümle: neden şimdi bu gönderiyi çıkmalıyız",
 "headline": "metnin ilk satırı, dikkat çekici kısa soru/çağrı, en fazla 7 kelime, ör. Bayram tatili planın hazır mı?",
 "body": "gönderi metni: EN FAZLA 2 kısa cümle (toplam ~250 karakter), samimi, sen diye hitap, emoji yok, link yok, hashtag yok, fiyat yok; dönemi ve neden şimdi bilet bakmak gerektiğini anlat. Dip Bilet'in ne yaptığını ANLATMA (o pitch alanında). Doğrulanamayan kesin bilgi uydurma (ör. 'uçaklar doldu', 'fiyatlar %30 arttı', 'son 10 koltuk' YASAK); 'erken bakan avantajlı olur' gibi genel ifadeler serbest",
 "pitch": "Siteyi ballandıra ballandıra tanıtan EN FAZLA 2 kısa cümle (toplam ~220 karakter); okuyan 'neymiş bu Dip Bilet' desin. Yalnız şu gerçekleri kullan, başka iddia uydurma: Dip Bilet'e özel bozuk / hatalı fiyatlı biletler; %80'e varan indirimler; İstanbul ve Ankara kalkışlı uçuşlar her gün taranır; dip fiyat yakalanınca üyelere anında bildirim gelir; tamamen ücretsiz, üyelik ücretsiz. Samimi, heyecanlı ama abartısız; emoji yok, link yok, hashtag yok; her seferinde farklı cümlelerle",
 "hashtags": ["#..."],
 "photoCodes": ["KOD","KOD","KOD"]}`;

  let plan: PromoPlan;
  try {
    plan = await geminiJson<PromoPlan>(prompt, 0.8);
  } catch (err) {
    log(`tanıtım planı yapılamadı: ${(err as Error).message}`);
    return { status: "none" };
  }
  if (!plan.post && !mustPost) {
    log(`ajan bugün tanıtım gerekmez dedi: ${plan.whyNow ?? ""}`);
    return { status: "skip" };
  }
  // Tanıtımda "2027 yaz tatili", "9 günlük bayram" gibi rakamlar doğal; yalnız fiyat/link/hashtag yasak.
  const body = cleanSentences(plan.body ?? "", { maxLen: 400, allowNumbers: true });
  const headline = (plan.headline ?? "").trim().slice(0, 80);
  if (!body || !headline) {
    log(`tanıtım metni eksik/uygunsuz geldi: ${JSON.stringify({ headline: plan.headline, body: plan.body })}`);
    return { status: "none" };
  }
  const known = new Set(catalog.map((c) => c.code));
  const codes = (plan.photoCodes ?? []).map((c) => String(c).toUpperCase()).filter((c) => known.has(c));
  const photos = codes.map((c) => destPhotoSets(c)[0]?.full).filter(Boolean) as string[];
  if (photos.length === 0) photos.push(...(destPhotoSets("AYT")[0] ? [destPhotoSets("AYT")[0]!.full] : []));
  const tags = ["#DipBilet", "#UcuzUçakBileti", ...(plan.hashtags ?? [])]
    .map((t) => (t.startsWith("#") ? t : `#${t}`))
    .map((t) => "#" + t.slice(1).replace(/[^\p{L}\p{N}]+/gu, ""))
    .filter((t, i, a) => {
      const fold = (x: string) => x.toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i");
      return t.length > 2 && a.findIndex((o) => fold(o) === fold(t)) === i;
    })
    .slice(0, 6)
    .join(" ");
  const pitch =
    cleanSentences(plan.pitch ?? "", { maxLen: 340, allowNumbers: true }) ??
    "Dip Bilet'te sadece bize özel bozuk fiyatlı biletler ve %80'e varan indirimler var. İstanbul ve Ankara kalkışlı uçuşları her gün tarıyoruz, dip fiyatı yakaladığımız an sana haber veriyoruz.";
  const caption = [
    headline,
    body,
    pitch,
    "Tamamen ücretsiz üye ol, fırsatları ilk sen gör.",
    "dipbilet.com",
    tags,
  ].join("\n\n");
  // Tanıtımda görselin üstüne yazı yok: yalnız fotoğraf + db rozeti; söz açıklamada.
  const art = { photos: photos.slice(0, 3), title: "", lines: [] as string[], big: "" };
  const images = await renderOptions(admin, id, art.photos, art, log);
  if (images.length === 0) throw new Error("hiç görsel üretilemedi");

  const next = upcomingEvents(today.iso)[0];
  const reason = [
    `Bugün ${trDateLong(today.iso)}.`,
    next && next.inDays >= 0 ? `${next.name} ${next.inDays} gün sonra.` : "",
    plan.whyNow?.trim() ?? "",
    "Hemen bir tanıtım gönderisi çıkalım.",
  ]
    .filter(Boolean)
    .join(" ");

  const draft: SocialDraft = {
    id,
    kind: "promo",
    postDate: today.iso,
    createdAt: new Date().toISOString(),
    status: "pending",
    token: randomBytes(18).toString("hex"),
    reason,
    caption,
    images,
    art,
    promo: { theme: plan.theme?.trim() || headline, headline },
  };
  await saveDraft(admin, draft);
  if (!opts.noMail) await mailDraft(admin, draft, opts.mailTo, log);
  return { status: "created", draft };
}

// ---------------------------------------------------------------------------
// Mail

function escHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function approvalUrl(draft: SocialDraft, extra: Record<string, string>) {
  const q = new URLSearchParams({ id: draft.id, t: draft.token, ...extra });
  return `${SITE}/sosyal/onay?${q.toString()}`;
}

export async function mailDraft(admin: SupabaseClient, draft: SocialDraft, to: string | undefined, log: AgentLog) {
  const recipient = (to ?? process.env.SOCIAL_DRAFT_EMAIL ?? "").trim();
  if (!recipient) {
    log("SOCIAL_DRAFT_EMAIL yok — mail atılmadı");
    return;
  }
  const urls = await signedImageUrls(admin, draft);
  const kindLabel = draft.kind === "deal" ? `Fırsat gönderisi: ${draft.deal?.city}` : `Tanıtım gönderisi: ${draft.promo?.theme}`;
  const subject = `Taslak onay bekliyor — ${kindLabel}`;
  const cards = urls
    .map(
      (u, i) => `<td style="padding:6px;vertical-align:top;width:33%">
        <img src="${escHtml(u)}" width="180" style="width:100%;max-width:180px;border-radius:10px;display:block" alt="Seçenek ${i + 1}"/>
        <a href="${escHtml(approvalUrl(draft, { g: String(i + 1) }))}" style="display:block;margin-top:8px;background:#00153d;color:#fff;text-decoration:none;text-align:center;padding:10px 6px;border-radius:8px;font-weight:bold;font-size:14px">Bu görselle onayla</a>
      </td>`,
    )
    .join("");
  const html = `<div style="font-family:Arial,sans-serif;color:#00153d;max-width:600px;line-height:1.5">
  <h2 style="margin:0 0 8px">${escHtml(kindLabel)}</h2>
  <p style="background:#f2f5fb;border-radius:10px;padding:12px 14px;margin:0 0 14px">${escHtml(draft.reason)}<br/><strong>Taslağa bak, onaylayacak mısın?</strong></p>
  <table role="presentation" style="width:100%;border-collapse:collapse"><tr>${cards}</tr></table>
  <h3 style="margin:18px 0 6px">Açıklama (Instagram + X)</h3>
  <pre style="white-space:pre-wrap;font-family:Arial,sans-serif;background:#f7f7f7;border-radius:10px;padding:12px;margin:0">${escHtml(draft.caption)}</pre>
  <p style="margin:18px 0 6px"><a href="${escHtml(approvalUrl(draft, { karar: "red" }))}" style="color:#b00020;font-weight:bold">Onaylamıyorum, sil</a></p>
  <p style="color:#666;font-size:13px;margin:6px 0 0">Onaylarsan bugün 20:00'de paylaşılır. Hiçbir şey yapmazsan taslak bugün 20:00'de kendiliğinden silinir.</p>
</div>`;
  const text = [
    kindLabel,
    "",
    draft.reason,
    "Taslağa bak, onaylayacak mısın?",
    "",
    ...urls.map((_, i) => `Seçenek ${i + 1} ile onayla: ${approvalUrl(draft, { g: String(i + 1) })}`),
    `Onaylamıyorum, sil: ${approvalUrl(draft, { karar: "red" })}`,
    "",
    draft.caption,
  ].join("\n");
  const res = await sendEmail({ to: recipient, subject, html, text });
  log(res.ok ? `mail gönderildi: ${subject}` : `mail gönderilemedi: ${res.error}`);
}
