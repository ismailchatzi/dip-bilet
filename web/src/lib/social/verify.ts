/**
 * Gönderi öncesi fiyat teyidi — Aviasales (Travelpayouts resmi fiyat servisi), Scrappa'ya hiç dokunmaz.
 * Aynı rota + aynı tarihler için Aviasales'in son birkaç gündeki fiyatına bakar:
 * kartta görünen fiyatın en fazla ~%2 üstündeyse (97 $ → 98 $'a kadar) ya da altındaysa "ok".
 * Veri yoksa / eskiyse / pahalıysa o kart paylaşılmaz, ajan sıradaki karta geçer.
 * Kiwi.com ve Trip.com'un açık fiyat servisi yok (tarayıcı otomasyonu gerekir) — bakılmaz.
 */

/** Kart fiyatının en fazla bu katı kabul (97 → 98). */
export const SOCIAL_PRICE_TOLERANCE = 1.02;
/** Aviasales fiyatı en fazla bu kadar gün önce aranmış olsun. */
const MAX_SEARCH_AGE_DAYS = 4;

export type VerifyResult =
  | { status: "ok"; aviasalesUsd: number }
  | { status: "fail"; aviasalesUsd: number | null; reason: string };

type TpRow = { price?: number; link?: string; origin_airport?: string; destination_airport?: string };

/** link içindeki search_date=26122026 → gün sayısı. */
function searchAgeDays(link: string | undefined, now = Date.now()) {
  const m = link?.match(/search_date=(\d{2})(\d{2})(\d{4})/);
  if (!m) return null;
  const t = Date.parse(`${m[3]}-${m[2]}-${m[1]}T12:00:00Z`);
  return Number.isFinite(t) ? Math.floor((now - t) / 86_400_000) : null;
}

export async function verifyDealPrice(trip: {
  origin: string;
  airport: string;
  out: string;
  ret: string;
  /** Kartta görünen fiyat (USD). */
  shownUsd: number;
}): Promise<VerifyResult> {
  const token = process.env.TRAVELPAYOUTS_TOKEN?.trim();
  if (!token) return { status: "fail", aviasalesUsd: null, reason: "TRAVELPAYOUTS_TOKEN yok" };
  const limit = Math.round(trip.shownUsd * SOCIAL_PRICE_TOLERANCE);
  // Kalkış: kartın havalimanı ve İstanbul şehir kodu (IST = IST+SAW). Varış: kartın havalimanı.
  const origins = [...new Set([trip.origin, "IST"])];
  let best: number | null = null;
  let note = "Aviasales'te bu tarihler için güncel fiyat yok";
  for (const origin of origins) {
    const q = new URLSearchParams({
      origin,
      destination: trip.airport,
      departure_at: trip.out,
      return_at: trip.ret,
      currency: "usd",
      one_way: "false",
      sorting: "price",
      limit: "10",
      token,
    });
    try {
      const res = await fetch(`https://api.travelpayouts.com/aviasales/v3/prices_for_dates?${q}`, {
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        note = `Aviasales HTTP ${res.status}`;
        continue;
      }
      const body = (await res.json()) as { data?: TpRow[] };
      for (const row of body.data ?? []) {
        const age = searchAgeDays(row.link);
        if (!row.price || row.price <= 0) continue;
        if (age == null || age > MAX_SEARCH_AGE_DAYS) {
          note = `Aviasales fiyatı eski (${age ?? "?"} gün önce aranmış)`;
          continue;
        }
        if (best == null || row.price < best) best = row.price;
      }
    } catch (err) {
      note = `Aviasales yanıt vermedi (${(err as Error).message})`;
    }
  }
  if (best != null && best <= limit) return { status: "ok", aviasalesUsd: best };
  if (best != null) return { status: "fail", aviasalesUsd: best, reason: `Aviasales $${best} > kabul sınırı $${limit}` };
  return { status: "fail", aviasalesUsd: null, reason: note };
}

/**
 * Trip.com + Kiwi.com sayfalarını VPS'teki görünmez tarayıcıyla açıp aynı tarihlerin fiyatını okur.
 * Tarayıcı ayrı klasörde (SOCIAL_BROWSER_DIR, ör. /root/browser-test: playwright + peek-price.mjs);
 * site projesine paket eklenmez. Klasör yoksa (ör. Netlify, kişisel bilgisayar) bakılmaz.
 * Aviasales sitesi robot doğrulaması çıkardığı için tarayıcıyla açılmaz (resmi servisi yukarıda).
 */
export async function verifyViaBrowser(trip: {
  origin: string;
  airport: string;
  out: string;
  ret: string;
  shownUsd: number;
  tripFrom: string;
  tripTo: string;
}): Promise<{ status: "ok"; site: string; usd: number } | { status: "fail"; seen: Record<string, number | null> } | null> {
  const dir = process.env.SOCIAL_BROWSER_DIR?.trim();
  if (!dir) return null;
  const { existsSync } = await import("node:fs");
  const { join } = await import("node:path");
  const script = join(dir, "peek-price.mjs");
  if (!existsSync(script)) return null;
  const { execFile } = await import("node:child_process");
  const raw = await new Promise<string>((resolveRun) => {
    execFile(
      process.execPath,
      [script, trip.origin, trip.airport, trip.out, trip.ret, trip.tripFrom, trip.tripTo],
      { cwd: dir, timeout: 4 * 60_000, maxBuffer: 1024 * 1024 },
      (_err, stdout) => resolveRun(String(stdout ?? "")),
    );
  });
  let seen: Record<string, number | null> = {};
  try {
    seen = JSON.parse(raw.trim().split("\n").pop() ?? "{}");
  } catch {
    return { status: "fail", seen: {} };
  }
  const limit = Math.round(trip.shownUsd * SOCIAL_PRICE_TOLERANCE);
  for (const site of ["trip", "kiwi"]) {
    const usd = seen[site];
    if (typeof usd === "number" && usd > 0 && usd <= limit) {
      return { status: "ok", site: site === "trip" ? "Trip.com" : "Kiwi.com", usd };
    }
  }
  return { status: "fail", seen };
}
