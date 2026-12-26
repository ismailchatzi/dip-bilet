import type { Deal, DealDateOption } from "@/lib/types";
import { destPhotoCode } from "@/lib/destination-photos";
import {
  findKnownDestination as findTrackedDestination,
  trackedDestinationLabel,
} from "@/lib/scan/scrappa-targets";
import { dealFixedStandardUsd, dealPriceCapUsd } from "@/lib/scan/dip-gate";
import { hubCityLabel, hubKey, hubOfAirport, type DepartureHub } from "@/lib/scan/hubs";
import {
  maxStopsForDest,
  nightsBetween,
  turkeyTodayIso,
  addDaysIso,
} from "@/lib/scan/trip-rules";

const DEST_COUNTRY: Record<string, string> = {
  ATH: "Yunanistan",
  BUD: "Macaristan",
  VIE: "Avusturya",
  SOF: "Bulgaristan",
  PRG: "Çekya",
  FCO: "İtalya",
  VCE: "İtalya",
  MXP: "İtalya",
  MUC: "Almanya",
  BER: "Almanya",
  FRA: "Almanya",
  TBS: "Gürcistan",
  GYD: "Azerbaycan",
  SJJ: "Bosna-Hersek",
  BEG: "Sırbistan",
  AMS: "Hollanda",
  TIA: "Arnavutluk",
  SKP: "Kuzey Makedonya",
  SSH: "Mısır",
  DXB: "BAE",
  CDG: "Fransa",
  MAD: "İspanya",
  BCN: "İspanya",
  LTN: "Birleşik Krallık",
  DPS: "Endonezya",
  HKT: "Tayland",
  MLE: "Maldivler",
  BKK: "Tayland",
  ORY: "Fransa",
  BGY: "İtalya",
  STN: "Birleşik Krallık",
  SHJ: "BAE",
  // Dış kaynak / Google Deals / elle kart şehirleri
  AUH: "BAE",
  AKX: "Kazakistan",
  CIT: "Kazakistan",
  ALA: "Kazakistan",
  ALC: "İspanya",
  AGP: "İspanya",
  BIO: "İspanya",
  VLC: "İspanya",
  SVQ: "İspanya",
  AER: "Rusya",
  OVB: "Rusya",
  SVX: "Rusya",
  AMM: "Ürdün",
  BRE: "Almanya",
  HAM: "Almanya",
  NUE: "Almanya",
  JED: "Suudi Arabistan",
  DMM: "Suudi Arabistan",
  BHX: "Birleşik Krallık",
  EDI: "Birleşik Krallık",
  BRS: "Birleşik Krallık",
  BLQ: "İtalya",
  PMO: "İtalya",
  BRI: "İtalya",
  CTA: "İtalya",
  NAP: "İtalya",
  NCE: "Fransa",
  BSL: "İsviçre",
  MLH: "İsviçre",
  CAI: "Mısır",
  HRG: "Mısır",
  DUB: "İrlanda",
  PVG: "Çin",
  SHA: "Çin",
  PEK: "Çin",
  PKX: "Çin",
  CAN: "Çin",
  BAH: "Bahreyn",
  BJL: "Gambiya",
  BGW: "Irak",
  BRU: "Belçika",
  CRL: "Belçika",
  CMN: "Fas",
  LIS: "Portekiz",
  MNL: "Filipinler",
  SKG: "Yunanistan",
  NBO: "Kenya",
  ECN: "KKTC",
  DEL: "Hindistan",
  BOM: "Hindistan",
  CPT: "Güney Afrika",
  KSY: "Türkiye",
  VAN: "Türkiye",
  MSR: "Türkiye",
  GZT: "Türkiye",
  BJV: "Türkiye",
  KYA: "Türkiye",
  KCM: "Türkiye",
  AJI: "Türkiye",
  DLM: "Türkiye",
  TJK: "Türkiye",
  COV: "Türkiye",
  ADB: "Türkiye",
  HTY: "Türkiye",
  IGD: "Türkiye",
  ERC: "Türkiye",
  ERZ: "Türkiye",
  VAS: "Türkiye",
  AYT: "Türkiye",
  MLX: "Türkiye",
  OGU: "Türkiye",
  RZV: "Türkiye",
  TZX: "Türkiye",
  ESB: "Türkiye",
  ADA: "Türkiye",
  DIY: "Türkiye",
  GZP: "Türkiye",
  ASR: "Türkiye",
  SZF: "Türkiye",
  EZS: "Türkiye",
  CGN: "Almanya",
  DTM: "Almanya",
  DUS: "Almanya",
  STR: "Almanya",
  HAJ: "Almanya",
  GUW: "Kazakistan",
  NQZ: "Kazakistan",
  ASM: "Eritre",
  EIN: "Hollanda",
  RTM: "Hollanda",
  BEY: "Lübnan",
  ALG: "Cezayir",
  BOD: "Fransa",
  LYS: "Fransa",
  MRS: "Fransa",
  MED: "Suudi Arabistan",
  RUH: "Suudi Arabistan",
  TPE: "Tayvan",
  OTP: "Romanya",
  JMK: "Yunanistan",
  SKD: "Özbekistan",
  ALP: "Suriye",
  DAM: "Suriye",
  PRN: "Kosova",
  TLV: "İsrail",
  KWI: "Kuveyt",
  DOH: "Katar",
  FLR: "İtalya",
  SPU: "Hırvatistan",
  NTE: "Fransa",
  TNG: "Fas",
  TFN: "İspanya",
  TFS: "İspanya",
  EVN: "Ermenistan",
  INI: "Sırbistan",
  TOS: "Norveç",
  RVN: "Finlandiya",
  PFO: "Kıbrıs",
  SCO: "Kazakistan",
  YIW: "Çin",
  ISU: "Irak",
  MRA: "Libya",
  HSA: "Kazakistan",
  LFW: "Togo",
  MQM: "Türkiye",
  // Uzak hat (remote-targets)
  JFK: "ABD",
  EWR: "ABD",
  LAX: "ABD",
  MIA: "ABD",
  GRU: "Brezilya",
  SYD: "Avustralya",
  HND: "Japonya",
  NRT: "Japonya",
  KIX: "Japonya",
  ITM: "Japonya",
  ICN: "Güney Kore",
  SEL: "Güney Kore",
  TYO: "Japonya",
  KUL: "Malezya",
  HKG: "Çin",
};

/** Bileti incele (Aviasales) vitrin fiyatından ~%3 düşük; yalnızca ekran. */
export const BOOKING_DISPLAY_FACTOR = 0.97;

export function displayDealPrice(amount: number) {
  if (!Number.isFinite(amount) || amount <= 0) return amount;
  return Math.floor(amount * BOOKING_DISPLAY_FACTOR);
}

export function displayDealDiscountPercent(deal: {
  price: number;
  averagePrice?: number;
  discountPercent?: number;
}) {
  const avg = deal.averagePrice;
  if (typeof avg === "number" && avg > 0) {
    const shown = displayDealPrice(deal.price);
    return Math.max(0, Math.round(((avg - shown) / avg) * 100));
  }
  return deal.discountPercent;
}

export function formatDealMoney(amount: number, currency: string) {
  if (currency === "USD") {
    return `$${Math.round(amount).toLocaleString("en-US")}`;
  }
  try {
    return new Intl.NumberFormat("tr-TR", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${amount.toLocaleString("tr-TR")} ${currency}`;
  }
}

export function formatDealDate(iso?: string) {
  if (!iso) return null;
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("tr-TR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
}

export function formatDealDateShort(iso?: string) {
  if (!iso) return null;
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("tr-TR", {
    day: "numeric",
    month: "short",
  }).format(d);
}

/** Fırsatın vitrine düştüğü TR günü. */
export function formatFoundDate(iso?: string) {
  if (!iso) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return formatDealDateShort(iso);
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const tr = new Date(t + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return formatDealDateShort(tr);
}

/** Kart ailesinin son aktivitesi (hero + diğer tarihler). Sıralama ve etiket buradan. */
export function familyLastDealFoundAt(deal: Deal): string {
  let latest = deal.foundAt ?? "";
  for (const opt of deal.dateOptions ?? []) {
    const t = opt.foundAt ?? "";
    if (t && t.localeCompare(latest) > 0) latest = t;
  }
  return latest;
}

export function dealFoundLabel(deal: Deal) {
  const day = formatFoundDate(deal.foundAt);
  return day ? `${day}’da yakalandı` : null;
}

/** Yakalanma günü (TR takvimi). */
export function dealFoundDateTr(foundAt?: string) {
  if (!foundAt) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(foundAt)) return foundAt;
  const t = Date.parse(foundAt);
  if (!Number.isFinite(t)) return null;
  return new Date(t + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * Eski fırsat damgası (takvim günü): bugün 21 ise 18 ve öncesi damgalı
 * → nightsBetween >= 3.
 * Not: ailede keep penceresi içi seçenek yoksa kart vitrinden düşer;
 * varsa hero taze+ucuz seçeneğe yükseltilir.
 */
export function isOldShowcaseDeal(deal: Deal, today = turkeyTodayIso()) {
  return isOldShowcaseFoundAt(deal.foundAt, today);
}

function isOldShowcaseFoundAt(foundAt: string | undefined, today: string) {
  const day = dealFoundDateTr(foundAt);
  if (!day) return false;
  return nightsBetween(day, today) >= 3;
}

/** Diğer tarihler: yakalanalı ≥2 takvim günü → eski fırsat. */
export function isOldDateOption(foundAt?: string, today = turkeyTodayIso()) {
  const day = dealFoundDateTr(foundAt);
  if (!day) return false;
  return nightsBetween(day, today) >= 2;
}

/** Diğer tarihlerde hero’dan ucuz ve taze seçenek vurgusu. */
export function isCheaperFreshDateOption(
  optPrice: number,
  heroPrice: number,
  foundAt?: string,
  today = turkeyTodayIso(),
) {
  return (
    !isOldDateOption(foundAt, today) &&
    displayDealPrice(optPrice) < displayDealPrice(heroPrice)
  );
}

function showcaseParts(deal: Deal) {
  if (
    deal.id.startsWith("scrappa:") ||
    deal.id.startsWith("gdeals:") ||
    deal.id.startsWith("manual:") ||
    deal.id.startsWith("external:")
  ) {
    return deal.id.split(":");
  }
  return null;
}

export function dealDestCode(deal: Deal) {
  const parts = showcaseParts(deal);
  if (parts) return parts[1] ?? "";
  return deal.destination.match(/\b([A-Z]{3})\b/)?.[1] ?? "";
}

/** Paris = CDG+ORY, Roma = FCO+CIA — vitrin/bildirimde tek şehir. */
export function canonicalDestCode(code: string) {
  const u = code.trim().toUpperCase();
  return findTrackedDestination(u)?.code ?? u;
}

/** Uçulan varış havalimanı (BGY, SHJ…) — rota satırı ve bilet linkleri. */
export function dealDestAirport(deal: Deal) {
  return deal.destAirport?.trim().toUpperCase() || dealDestCode(deal);
}

/** Şehrin ana havalimanından farklıysa uçulan havalimanı. */
function dealAirportOverride(deal: Deal) {
  const airport = dealDestAirport(deal);
  return airport && airport !== canonicalDestCode(dealDestCode(deal))
    ? airport
    : undefined;
}

/** Tarih seçeneği uygulanınca id / başlık / havalimanı şehre göre yeniden kurulur. */
function dateChoiceIdentity(template: Deal, destAirport?: string) {
  const city = canonicalDestCode(dealDestCode(template));
  const airport = destAirport && destAirport !== city ? destAirport : undefined;
  const tracked = city ? findTrackedDestination(city) : null;
  const sameAirport = (airport ?? city) === dealDestAirport(template);
  return {
    city,
    destAirport: airport,
    destination:
      tracked && !sameAirport
        ? trackedDestinationLabel(tracked, airport ?? city)
        : template.destination,
  };
}

/**
 * Profil / kart / isim → tek IATA (VIE, CDG…).
 * "Viyana", "vienna", "VIE", "Viyana (VIE)" aynı kapıya düşer.
 */
export function normalizeDestinationCode(input: string) {
  const raw = input.trim();
  if (!raw) return "";
  const fromPhoto = destPhotoCode(raw);
  if (fromPhoto) return canonicalDestCode(fromPhoto);
  const m = raw.match(/\b([A-Za-z]{3})\b/);
  if (m) return canonicalDestCode(m[1]!);
  return canonicalDestCode(raw);
}

export function dealCityKey(deal: Deal) {
  const code = dealDestCode(deal);
  if (code && findTrackedDestination(code)) {
    return canonicalDestCode(code);
  }
  const fromName = destPhotoCode(dealCityName(deal));
  if (fromName) return canonicalDestCode(fromName);
  // "Kuala Lumpur Federal Bölgesi" (Google Deals) ile "Kuala Lumpur" aynı şehir.
  const fromCode = code ? destPhotoCode(code) : null;
  if (fromCode) return canonicalDestCode(fromCode);
  // Takip edilmeyen havalimanlarında (örn. Londra: LHR/STN) aynı şehri tek kabul et.
  return dealCityName(deal);
}

export function siteOrigin() {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://dipbilet.com";
  return raw.replace(/\/$/, "");
}

export function dealAbsoluteHref(deal: Deal) {
  return `${siteOrigin()}${dealHref(deal)}`;
}

export function dealOutOrigin(deal: Deal) {
  const parts = showcaseParts(deal);
  if (parts) return parts[2] ?? "IST";
  const m = deal.departureLabel.match(/\b(IST|SAW|ESB)\b/);
  return m?.[1] ?? "IST";
}

/** Kalkış merkezi: Ankara (ESB) ya da İstanbul (IST/SAW). */
export function dealHub(deal: Deal): DepartureHub {
  return hubOfAirport(dealOutOrigin(deal));
}

/**
 * Kart anahtarı: şehir + kalkış merkezi. İstanbul "BER", Ankara "ESB:BER".
 * Ankara Berlin ile İstanbul Berlin ayrı kart; gruplama / değiştirme bununla.
 */
export function dealCardKey(deal: Deal) {
  return hubKey(dealHub(deal), dealCityKey(deal) || deal.destination);
}

export function dealReturnAirport(deal: Deal) {
  const parts = showcaseParts(deal);
  if (parts) return parts[4] ?? parts[2] ?? "IST";
  return dealOutOrigin(deal);
}

export function dealCityName(deal: Deal) {
  return deal.destination.replace(/\s*\([A-Z]{3}\)\s*$/, "").trim();
}

export function dealCityTitle(deal: Deal) {
  const city = dealCityName(deal);
  const country =
    DEST_COUNTRY[dealDestCode(deal)] ??
    (deal.country?.trim() ? deal.country.trim() : undefined);
  return country ? `${city}, ${country}` : city;
}

export function dealDateRange(deal: Deal) {
  const a = formatDealDate(deal.outboundDate);
  const b = formatDealDate(deal.returnDate);
  if (a && b) return `${a} – ${b}`;
  return a || b || "Esnek tarihler";
}

export function dealDateRangeShort(deal: Deal) {
  const a = formatDealDateShort(deal.outboundDate);
  const b = formatDealDateShort(deal.returnDate);
  if (a && b) return `${a} – ${b}`;
  return a || b || "Esnek tarihler";
}

export function dealRouteLine(deal: Deal) {
  const dest = dealDestAirport(deal);
  const out = dealOutOrigin(deal);
  const city = dealCityName(deal);
  return `${hubCityLabel(hubOfAirport(out))} (${out}) → ${city}${dest ? ` (${dest})` : ""}`;
}

function pbVarint(n: number) {
  const out: number[] = [];
  let x = n >>> 0;
  while (x > 0x7f) {
    out.push((x & 0x7f) | 0x80);
    x >>>= 7;
  }
  out.push(x);
  return out;
}

function pbTag(field: number, wire: number) {
  return pbVarint((field << 3) | wire);
}

function pbBytes(field: number, bytes: number[]) {
  return [...pbTag(field, 2), ...pbVarint(bytes.length), ...bytes];
}

function pbString(field: number, value: string) {
  return pbBytes(field, Array.from(new TextEncoder().encode(value)));
}

function pbVarintField(field: number, value: number) {
  return [...pbTag(field, 0), ...pbVarint(value)];
}

function googleAirportBlob(code: string) {
  return [...pbVarintField(1, 1), ...pbString(2, code.toUpperCase())];
}

function googleSegment(from: string, date: string, to: string) {
  return [
    ...pbBytes(13, googleAirportBlob(from)),
    ...pbString(2, date),
    ...pbBytes(14, googleAirportBlob(to)),
  ];
}

function toBase64Url(bytes: number[]) {
  const bin = String.fromCharCode(...bytes);
  const b64 =
    typeof btoa === "function"
      ? btoa(bin)
      : Buffer.from(bytes).toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/** Temiz tfs + #flt. /search?q= ve tfu Google anasayfasına atıyor. */
export function googleFlightsSearchUrl(
  outOrigin: string,
  dest: string,
  outDate: string,
  retDest: string,
  retDate: string,
) {
  const passengers = [
    ...pbTag(1, 0),
    0xff,
    0xff,
    0xff,
    0xff,
    0xff,
    0xff,
    0xff,
    0xff,
    0xff,
    0x01,
  ];
  const body = [
    ...pbVarintField(1, 28),
    ...pbVarintField(2, 2),
    ...pbBytes(3, googleSegment(outOrigin, outDate, dest)),
    ...pbBytes(3, googleSegment(dest, retDate, retDest)),
    ...pbVarintField(14, 1),
    ...pbBytes(16, passengers),
    ...pbVarintField(8, 1),
    ...pbVarintField(9, 1),
    ...pbVarintField(19, 1),
  ];
  const tfs = toBase64Url(body);
  const flt = `${outOrigin}.${dest}.${outDate}*${dest}.${retDest}.${retDate}`;
  return `https://www.google.com/travel/flights?hl=tr&gl=tr&curr=USD&sort=2&tfs=${tfs}#flt=${flt}`;
}

/** Kiwi arama — tarih + rota dolu. */
export function kiwiSearchUrl(
  outOrigin: string,
  dest: string,
  outDate: string,
  retDate: string,
) {
  const params = new URLSearchParams({
    from: outOrigin.toUpperCase(),
    to: dest.toUpperCase(),
    departure: outDate,
    return: retDate,
    currency: "usd",
  });
  return `https://www.kiwi.com/deep?${params.toString()}`;
}

/**
 * Travelpayouts üzerinden Kiwi. Marker yoksa link üretilmez.
 * @see https://support.travelpayouts.com/hc/en-us/articles/360010109719-Kiwi-com-affiliate-links
 */
export function kiwiAffiliateUrl(
  outOrigin: string,
  dest: string,
  outDate: string,
  retDate: string,
  subId?: string,
) {
  const marker = process.env.NEXT_PUBLIC_TRAVELPAYOUTS_MARKER?.trim();
  if (!marker) return undefined;
  const deep = kiwiSearchUrl(outOrigin, dest, outDate, retDate);
  const shmarker = subId ? `${marker}.${subId}` : marker;
  const params = new URLSearchParams({
    shmarker,
    promo_id: "3791",
    source_type: "customlink",
    type: "click",
    custom_url: deep,
  });
  return `https://c111.travelpayouts.com/click?${params.toString()}`;
}

function aviasalesSearchSlug(
  outOrigin: string,
  dest: string,
  outDate: string,
  retDate: string,
) {
  const [, om, od] = outDate.split("-");
  const [, rm, rd] = retDate.split("-");
  return `${outOrigin.toUpperCase()}${od}${om}${dest.toUpperCase()}${rd}${rm}1`;
}

/** Aviasales arama — /search slug otomatik tarar; anasayfa query otomatik başlamıyor. */
export function aviasalesSearchUrl(
  outOrigin: string,
  dest: string,
  outDate: string,
  retDate: string,
) {
  const slug = aviasalesSearchSlug(outOrigin, dest, outDate, retDate);
  const params = new URLSearchParams({
    origin_iata: outOrigin.toUpperCase(),
    destination_iata: dest.toUpperCase(),
    depart_date: outDate,
    return_date: retDate,
    adults: "1",
    children: "0",
    infants: "0",
    trip_class: "0",
    currency: "usd",
    locale: "en",
    with_request: "true",
  });
  const marker = process.env.NEXT_PUBLIC_TRAVELPAYOUTS_MARKER?.trim();
  if (marker) params.set("marker", marker);
  return `https://www.aviasales.com/search/${slug}?${params.toString()}`;
}

/**
 * Travelpayouts Aviasales. p=4114 hesap link üretecinden.
 * @see https://support.travelpayouts.com/hc/en-us/articles/5711895629714-Aviasales-affiliate-links
 */
export function aviasalesAffiliateUrl(
  outOrigin: string,
  dest: string,
  outDate: string,
  retDate: string,
  subId?: string,
) {
  const marker = process.env.NEXT_PUBLIC_TRAVELPAYOUTS_MARKER?.trim();
  if (!marker) return undefined;
  const deep = aviasalesSearchUrl(outOrigin, dest, outDate, retDate);
  const params = new URLSearchParams({
    campaign_id: "100",
    marker: subId ? `${marker}.${subId}` : marker,
    p: "4114",
    trs: "560475",
    u: deep,
  });
  return `https://tp.media/r?${params.toString()}`;
}

/**
 * Trip.com affiliate link — env yoksa (client tarafında erişilemeyen değerler)
 * basit arama URL'i döndürür; her zaman bir link üretilir.
 */
export function tripcomUrl(
  outOrigin: string,
  dest: string,
  outDate: string,
  retDate: string,
): string {
  const dcity = (TRIPCOM_CITY[outOrigin.toUpperCase()] ?? outOrigin).toLowerCase();
  const acity = (TRIPCOM_CITY[dest.toUpperCase()] ?? dest).toLowerCase();
  const params = new URLSearchParams({
    dcity,
    acity,
    ddate: outDate,
    rdate: retDate,
    triptype: "rt",
    class: "y",
    quantity: "1",
    Allianceid: "10131696",
    SID: "328743822",
    trip_sub3: "D19299933",
  });
  return `https://www.trip.com/flights/showfarefirst?${params.toString()}`;
}

/** Trip.com şehir kodu — havalimanı değil şehir (IST/PAR/ROM). */
const TRIPCOM_CITY: Record<string, string> = {
  IST: "IST",
  SAW: "IST",
  FCO: "ROM",
  CIA: "ROM",
  CDG: "PAR",
  ORY: "PAR",
  TSF: "VCE",
  BGY: "MIL",
  MXP: "MIL",
  LIN: "MIL",
};

export function tripcomCity(iata: string) {
  const code = iata.toUpperCase();
  return TRIPCOM_CITY[code] ?? code;
}

/**
 * Trip.com gidiş-dönüş arama. `/flights/tickets-IST-PAR` 404 verir;
 * affiliate arama sayfası `showfarefirst` + `rdate` + `triptype=rt`.
 */
export function tripcomAffiliateUrl(
  outOrigin: string,
  dest: string,
  outDate: string,
  retDate: string,
  subId?: string,
) {
  const alliance = process.env.TRIPCOM_ALLIANCE_ID?.trim();
  const sid = process.env.TRIPCOM_SID?.trim();
  if (!alliance || !sid) return undefined;
  const dcity = tripcomCity(outOrigin).toLowerCase();
  const acity = tripcomCity(dest).toLowerCase();
  const params = new URLSearchParams({
    dcity,
    acity,
    ddate: outDate,
    rdate: retDate,
    triptype: "rt",
    class: "y",
    quantity: "1",
    Allianceid: alliance,
    SID: sid,
  });
  const sub1 = subId?.trim();
  if (sub1) params.set("trip_sub1", sub1);
  const sub3 = process.env.TRIPCOM_TRIP_SUB3?.trim();
  if (sub3) params.set("trip_sub3", sub3);
  return `https://www.trip.com/flights/showfarefirst?${params.toString()}`;
}

/** Vitrin CTA — tıklanınca Kiwi vs Aviasales, ucuz olan (yoksa Trip.com / Aviasales). */
export function dealBookingUrl(deal: Deal) {
  const out = dealOutOrigin(deal);
  const dest = dealDestAirport(deal);
  const od = deal.outboundDate;
  const rd = deal.returnDate;
  if (
    out &&
    dest &&
    od &&
    rd &&
    /^\d{4}-\d{2}-\d{2}$/.test(od) &&
    /^\d{4}-\d{2}-\d{2}$/.test(rd)
  ) {
    const params = new URLSearchParams({
      o: out,
      d: dest,
      out: od,
      ret: rd,
    });
    const sub = dealDestCode(deal);
    if (sub) params.set("sub", sub);
    const base = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ?? "";
    return `${base}/api/deals/book?${params.toString()}`;
  }
  return undefined;
}

export function cheapestDealPerCity(deals: Deal[]) {
  const best = new Map<string, Deal>();
  for (const deal of deals) {
    const key = dealCardKey(deal);
    const cur = best.get(key);
    if (!cur || deal.price < cur.price) best.set(key, deal);
  }
  return deals.filter((deal) => {
    const key = dealCardKey(deal);
    return best.get(key)?.id === deal.id;
  });
}

/** Gidiş ±7 gün = aynı fırsat kümesi (vitrinde tek kart). */
export const DATE_CLUSTER_DAYS = 7;

function outboundDaysApart(a?: string, b?: string) {
  if (!a || !b) return Infinity;
  const ms = Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`);
  if (!Number.isFinite(ms)) return Infinity;
  return Math.abs(Math.round(ms / 86_400_000));
}

export function sameDateCluster(a: Deal, b: Deal) {
  return outboundDaysApart(a.outboundDate, b.outboundDate) <= DATE_CLUSTER_DAYS;
}

export const MAX_DATE_OPTIONS = 10;

function dealSourcePrefix(deal: Deal): "gdeals" | "scrappa" | "manual" | "external" {
  if (deal.id.startsWith("gdeals:")) return "gdeals";
  if (deal.id.startsWith("manual:")) return "manual";
  if (deal.id.startsWith("external:")) return "external";
  return "scrappa";
}

function optionTripKey(opt: Pick<DealDateOption, "outboundDate" | "returnDate">) {
  return `${opt.outboundDate}|${opt.returnDate}`;
}

function dealToDateOption(deal: Deal): DealDateOption | null {
  if (!deal.outboundDate || !deal.returnDate) return null;
  return {
    outboundDate: deal.outboundDate,
    returnDate: deal.returnDate,
    price: deal.price,
    airline: deal.airline,
    origin: dealOutOrigin(deal),
    foundAt: deal.foundAt,
    source: dealSourcePrefix(deal),
    destAirport: dealAirportOverride(deal),
  };
}

function flattenDateOptions(deal: Deal): DealDateOption[] {
  const head = dealToDateOption(deal);
  const extra = (deal.dateOptions ?? []).filter(
    (o) => o.outboundDate && o.returnDate,
  );
  return head ? [head, ...extra] : extra;
}

function applyDateOption(template: Deal, opt: DealDateOption): Deal {
  const { city: dest, destAirport, destination } = dateChoiceIdentity(
    template,
    opt.destAirport,
  );
  const origin = (opt.origin || dealOutOrigin(template)).toUpperCase();
  const prefix = opt.source ?? dealSourcePrefix(template);
  return {
    ...template,
    destination,
    destAirport,
    price: opt.price,
    outboundDate: opt.outboundDate,
    returnDate: opt.returnDate,
    airline: opt.airline || template.airline,
    foundAt: opt.foundAt || template.foundAt,
    departureLabel: `İstanbul (${origin})`,
    id: dest
      ? `${prefix}:${dest}:${origin}:${opt.outboundDate}:${origin}:${opt.returnDate}`
      : template.id,
    dateOptions: undefined,
  };
}

function compareFoundAtDesc(a?: string, b?: string) {
  return (b ?? "").localeCompare(a ?? "");
}

/** Diğer tarihler: yeniden eskiye; fazlası en eski kayıtlardan kesilir. */
function capDateOptions(opts: DealDateOption[]): DealDateOption[] {
  return [...opts]
    .sort(
      (a, b) =>
        compareFoundAtDesc(a.foundAt, b.foundAt) || a.price - b.price,
    )
    .slice(0, MAX_DATE_OPTIONS);
}

/**
 * Vitrin keep: yakalanma günü bugünden geriye bu kadar gün (dahil).
 * Örn. 7 Eyl → 28 Ağu ve sonrası taze sayılır.
 */
export const SHOWCASE_FOUND_KEEP_DAYS = 10;

export function isFoundAtWithinKeep(
  foundAt: string | undefined,
  today = turkeyTodayIso(),
) {
  const day = dealFoundDateTr(foundAt);
  if (!day) return true;
  return day >= addDaysIso(today, -SHOWCASE_FOUND_KEEP_DAYS);
}

/**
 * Ailede keep içi + uçuşu gelmemiş seçenek varsa: hero = “eski fırsat” damgası
 * almamış seçeneklerin en ucuzu (eşitlikte en yeni); hiçbiri yoksa keep içi en ucuz.
 * Eşik üstü fiyatlar aday bile sayılmaz. Hiç uygun seçenek yoksa null.
 */
export function promoteFreshHeroDeal(
  deal: Deal,
  today = turkeyTodayIso(),
): Deal | null {
  const cap = dealPriceCapUsd(deal);
  const fresh = flattenDateOptions(deal).filter((o) => {
    if (!isFoundAtWithinKeep(o.foundAt, today)) return false;
    if (o.outboundDate && o.outboundDate < today) return false;
    if (cap != null && !(o.price > 0 && o.price <= cap)) return false;
    return true;
  });
  if (fresh.length === 0) return null;

  const recent = fresh.filter((o) => !isOldShowcaseFoundAt(o.foundAt, today));
  const pool = recent.length > 0 ? recent : fresh;
  pool.sort(
    (a, b) =>
      a.price - b.price || compareFoundAtDesc(a.foundAt, b.foundAt),
  );
  const head = pool[0]!;
  const hero = applyDateOption(deal, head);
  const headKey = optionTripKey(head);
  const others = flattenDateOptions(deal).filter((o) => {
    if (optionTripKey(o) === headKey) return false;
    if (cap != null && !(o.price > 0 && o.price <= cap)) return false;
    return true;
  });
  hero.dateOptions = capDateOptions(others);
  if (
    typeof hero.averagePrice === "number" &&
    hero.averagePrice > 0 &&
    hero.price > 0
  ) {
    hero.discountPercent = Math.max(
      0,
      Math.round(((hero.averagePrice - hero.price) / hero.averagePrice) * 100),
    );
  }
  return hero;
}

/**
 * Yazma / okuma: eşik üstü hero veya seçenek bırakma.
 * Üstündeyse ailede eşik altı tarih varsa onu hero yap; yoksa kartı düşür.
 */
export function enforceDealThreshold(deal: Deal): Deal | null {
  const cap = dealPriceCapUsd(deal);
  if (cap == null) return deal;
  const under = flattenDateOptions(deal).filter(
    (o) => Number.isFinite(o.price) && o.price > 0 && o.price <= cap,
  );
  if (under.length === 0) return null;
  under.sort(
    (a, b) =>
      a.price - b.price || compareFoundAtDesc(a.foundAt, b.foundAt),
  );
  const hero = applyDateOption(deal, under[0]!);
  hero.dateOptions = capDateOptions(under.slice(1));
  const fixedStandard = dealFixedStandardUsd(hero);
  if (fixedStandard != null) hero.averagePrice = fixedStandard;
  if (
    typeof hero.averagePrice === "number" &&
    hero.averagePrice > 0 &&
    hero.price > 0
  ) {
    hero.discountPercent = Math.max(
      0,
      Math.round(((hero.averagePrice - hero.price) / hero.averagePrice) * 100),
    );
  }
  return hero;
}

/** Şehir başına 1 kart: kahraman = en ucuz tarih; diğerleri max 10, yenilik sırası. */
export function foldOneCardPerCity(deals: Deal[]): Deal[] {
  const byCity = new Map<string, Deal[]>();
  for (const deal of deals) {
    const key = dealCardKey(deal);
    const list = byCity.get(key) ?? [];
    list.push(deal);
    byCity.set(key, list);
  }
  const heroes: Deal[] = [];
  for (const group of byCity.values()) {
    const best = new Map<string, { opt: DealDateOption; template: Deal }>();
    for (const deal of group) {
      for (const opt of flattenDateOptions(deal)) {
        const k = optionTripKey(opt);
        const prev = best.get(k);
        if (!prev || opt.price < prev.opt.price) {
          best.set(k, { opt, template: deal });
        }
      }
    }
    const unique = [...best.values()].sort(
      (a, b) =>
        a.opt.price - b.opt.price ||
        compareFoundAtDesc(a.opt.foundAt, b.opt.foundAt),
    );
    const head = unique[0];
    if (!head) continue;
    const hero = applyDateOption(head.template, head.opt);
    hero.dateOptions = capDateOptions(unique.slice(1).map((x) => x.opt));
    heroes.push(hero);
  }
  return heroes;
}

/**
 * Vitrin okuma: şehir kartı + eşik kapısı + taze hero.
 * Hero seçimi en son: eşik kapısı en ucuzu yeniden hero yapar, tazeliği ezmesin.
 */
export function vitrinHeroDeals(deals: Deal[], today = turkeyTodayIso()) {
  return foldOneCardPerCity(deals)
    .map(enforceDealThreshold)
    .filter((d): d is Deal => d != null)
    .map((d) => promoteFreshHeroDeal(d, today))
    .filter((d): d is Deal => d != null);
}

export function otherCityDeals(current: Deal, all: Deal[]) {
  const code = dealDestCode(current);
  if (!code) return [];
  return all
    .filter(
      (d) =>
        d.id !== current.id &&
        dealDestCode(d) === code &&
        dealHub(d) === dealHub(current) &&
        sameDateCluster(current, d) &&
        d.price === current.price,
    )
    .sort(
      (a, b) =>
        (a.outboundDate ?? "").localeCompare(b.outboundDate ?? "") ||
        a.price - b.price,
    );
}

export type DealDateChoice = {
  outboundDate: string;
  returnDate: string;
  price: number;
  airline?: string;
  origin?: string;
  foundAt?: string;
  source?: "gdeals" | "scrappa" | "manual" | "external";
  destAirport?: string;
};

export function dealDateChoices(deal: Deal): DealDateChoice[] {
  const cap = dealPriceCapUsd(deal);
  const origin = dealOutOrigin(deal);
  const head: DealDateChoice[] =
    deal.outboundDate && deal.returnDate
      ? [
          {
            outboundDate: deal.outboundDate,
            returnDate: deal.returnDate,
            price: deal.price,
            airline: deal.airline,
            origin,
            foundAt: deal.foundAt,
            source: dealSourcePrefix(deal),
            destAirport: dealAirportOverride(deal),
          },
        ]
      : [];
  const extra = (deal.dateOptions ?? []).filter(
    (o) =>
      o.outboundDate &&
      o.returnDate &&
      `${o.outboundDate}|${o.returnDate}` !==
        `${deal.outboundDate}|${deal.returnDate}`,
  );
  return [...head, ...extra].filter(
    (o) => cap == null || (o.price > 0 && o.price <= cap),
  );
}

export function dealWithDateChoice(deal: Deal, choice: DealDateChoice): Deal {
  const { city: dest, destAirport, destination } = dateChoiceIdentity(
    deal,
    choice.destAirport,
  );
  const origin = (choice.origin || dealOutOrigin(deal)).toUpperCase();
  const prefix = choice.source ?? dealSourcePrefix(deal);
  return {
    ...deal,
    destination,
    destAirport,
    price: choice.price,
    outboundDate: choice.outboundDate,
    returnDate: choice.returnDate,
    airline: choice.airline || deal.airline,
    foundAt: choice.foundAt || deal.foundAt,
    departureLabel: `İstanbul (${origin})`,
    id: dest
      ? `${prefix}:${dest}:${origin}:${choice.outboundDate}:${origin}:${choice.returnDate}`
      : deal.id,
  };
}

/** Kart + diğer tarihler: her tarih çifti ayrı fırsat. */
export function showcaseTripDeals(deals: Deal[]): Deal[] {
  const best = new Map<string, Deal>();
  for (const deal of deals) {
    for (const choice of dealDateChoices(deal)) {
      const trip = dealWithDateChoice(deal, choice);
      const key = `${dealCardKey(trip)}|${trip.outboundDate}|${trip.returnDate}`;
      const prev = best.get(key);
      if (!prev || trip.price < prev.price) best.set(key, trip);
    }
  }
  return [...best.values()];
}

export function dealHref(deal: Deal) {
  return `/firsatlarim/${encodeURIComponent(deal.id)}`;
}

/** departure_code tek ("IST") ya da çoklu ("IST,ESB") olabilir. */
export function dealMatchesDeparture(deal: Deal, departureCode: string) {
  return departureCode.split(",").some((raw) => {
    const code = raw.trim().toUpperCase();
    if (code === "ESB") return dealHub(deal) === "ESB";
    if (code === "IST_ONLY") return dealOutOrigin(deal) === "IST";
    if (code === "SAW_ONLY") return dealOutOrigin(deal) === "SAW";
    return dealHub(deal) === "IST";
  });
}

export function dealMatchesOrigins(deal: Deal, origins: string[]) {
  if (origins.length === 0) return true;
  return origins.includes(dealOutOrigin(deal));
}

export function dealMatchesDests(deal: Deal, dests: string[]) {
  if (dests.length === 0) return true;
  const city = normalizeDestinationCode(dealCityKey(deal));
  return dests.some((code) => normalizeDestinationCode(code) === city);
}

const TURKEY_IATA = new Set([
  "IST",
  "SAW",
  "ESB",
  "ADB",
  "AYT",
  "BJV",
  "DLM",
  "TZX",
  "ASR",
  "ADA",
  "GZT",
  "VAN",
  "DIY",
  "EZS",
  "SZF",
  "NAV",
  "KSY",
  "KYA",
  "IGD",
  "BAL",
  "EDO",
  "YEI",
  "OGU",
  "TEQ",
  "MQM",
  "KCM",
  "GNY",
  "SFQ",
  "VAS",
  "ERZ",
  "ERC",
  "AJI",
  "BZI",
  "DNZ",
  "USQ",
  "ISE",
  "NOP",
  "ONQ",
  "CII",
  "KZR",
  "ADF",
  "MQF",
  "NKT",
  "SXZ",
  "TJK",
  "AOE",
  "HTY",
  "COV",
  "GZP",
  "MLX",
  "KFS",
  "BGG",
  "YKO",
  "MSR",
  "CKZ",
  "RZV",
  "BDM",
]);

export type FlightTypeFilter = "domestic" | "international";

export function isDomesticDeal(deal: Deal) {
  const code = dealDestCode(deal).toUpperCase();
  if (TURKEY_IATA.has(code)) return true;
  const country = deal.country?.trim().toLocaleLowerCase("tr-TR") ?? "";
  return country === "türkiye" || country === "turkiye" || country === "turkey";
}

/** Hiçbiri veya ikisi seçiliyse tüm uçuşlar. */
export function dealMatchesFlightTypes(
  deal: Deal,
  types: FlightTypeFilter[],
) {
  if (types.length === 0 || types.length === 2) return true;
  if (types[0] === "domestic") return isDomesticDeal(deal);
  return !isDomesticDeal(deal);
}

export function dealCabin() {
  return "Ekonomi";
}

/** Kart altı soluk kod: D… Google / S… Scrappa / E… dış kaynak + 4 harf + eklenme saati HHMM (TR). */
export function dealSourceCipher(deal: Deal) {
  const prefix = deal.id.startsWith("gdeals:")
    ? "D"
    : deal.id.startsWith("scrappa:")
      ? "S"
      : deal.id.startsWith("manual:")
        ? "M"
        : deal.id.startsWith("external:")
          ? "E"
          : null;
  if (!prefix) return null;
  const letters = "BCDFGHJKMNPQRTVWXZ";
  let n = 2166136261;
  for (const ch of deal.id) {
    n ^= ch.charCodeAt(0);
    n = Math.imul(n, 16777619);
  }
  let tail = "";
  let x = n >>> 0;
  for (let i = 0; i < 4; i++) {
    tail += letters[x % letters.length];
    x = Math.floor(x / letters.length);
  }
  const hhmm = foundAtHhmmTr(deal.foundAt);
  return hhmm ? `${prefix}${tail}${hhmm}` : `${prefix}${tail}`;
}

/** foundAt → TR saati HHMM (örn. 02:35 → 0235). */
function foundAtHhmmTr(foundAt?: string) {
  if (!foundAt) return null;
  const t = Date.parse(foundAt);
  if (!Number.isFinite(t)) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Istanbul",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(t));
  const hour = parts.find((p) => p.type === "hour")?.value;
  const minute = parts.find((p) => p.type === "minute")?.value;
  if (!hour || !minute) return null;
  return `${hour}${minute}`;
}

/** Tek yön IST+SAW toplamı; paket doğrulanmamış. Vitrine konmaz. */
export function isUnverifiedOneWaySum(deal: Deal) {
  if (!deal.id.startsWith("scrappa:")) return false;
  return dealOutOrigin(deal) !== dealReturnAirport(deal);
}

export function dealWithinStopLimit(deal: Deal) {
  if (typeof deal.stops !== "number") return true;
  return deal.stops <= maxStopsForDest(dealDestCode(deal));
}

export function dealStopsLabel(deal: Deal) {
  if (typeof deal.stops !== "number") return "—";
  const base = deal.stops === 0 ? "Direkt" : `${deal.stops} aktarma`;
  if (deal.selfTransfer) {
    return `${base} · yolcu sorumluluğunda aktarma`;
  }
  return base;
}
