import { maxStopsForDest, scrappaMaxStopsParam } from "@/lib/scan/trip-rules";

type ScrappaLeg = {
  airline?: string;
  airline_code?: string;
  airline_name?: string;
  flight_number?: string | number;
  number?: string | number;
  stops?: number;
  self_transfer?: boolean;
};

type ScrappaFlight = {
  price?: number;
  currency?: string;
  airline?: string;
  airline_code?: string;
  airline_name?: string;
  flight_number?: string | number;
  booking_token?: string;
  bookingToken?: string;
  token?: string;
  departure_token?: string;
  stops?: number;
  outbound_stops?: number | null;
  return_stops?: number | null;
  itinerary_complete?: boolean;
  price_type?: string;
  total_duration_minutes?: number;
  self_transfer?: boolean;
  is_self_transfer?: boolean;
  separate_tickets?: boolean;
  extensions?: string[];
  legs?: ScrappaLeg[];
};

/** Paket cevabında `stops` gidiş + dönüş toplamı (1+1 = 2); yön başı sınır için önce yön alanları. */
function flightStops(f: ScrappaFlight) {
  const out =
    typeof f.outbound_stops === "number" ? f.outbound_stops : null;
  const ret = typeof f.return_stops === "number" ? f.return_stops : null;
  if (out != null && ret != null) return Math.max(out, ret);
  if (typeof f.stops === "number") return f.stops;
  if (out != null) return out;
  if (typeof f.legs?.[0]?.stops === "number") return f.legs[0].stops;
  return null;
}

function flightSelfTransfer(f: ScrappaFlight) {
  if (f.self_transfer || f.is_self_transfer || f.separate_tickets) return true;
  if (f.legs?.some((l) => l.self_transfer)) return true;
  const blob = [...(f.extensions ?? []), JSON.stringify(f.legs ?? [])]
    .join(" ")
    .toLowerCase();
  return (
    blob.includes("self_transfer") ||
    blob.includes("self-transfer") ||
    blob.includes("yolcu sorumluluğunda")
  );
}

function rankCheapest(flights: ScrappaFlight[], maxStops: number) {
  return flights
    .filter((f) => typeof f.price === "number" && f.price! > 0)
    .filter((f) => {
      const stops = flightStops(f);
      return stops == null || stops <= maxStops;
    })
    .sort((a, b) => a.price! - b.price!);
}

function pickCheapest(flights: ScrappaFlight[], maxStops: number) {
  return rankCheapest(flights, maxStops)[0] ?? null;
}

export type ScrappaOutageKind = "session" | "transient";

export class ScrappaUnavailableError extends Error {
  status: number;
  reason: string;
  kind: ScrappaOutageKind;
  stage?: "outbound" | "complete" | "one-way" | "booking";
  durationMs?: number;
  constructor(
    status: number,
    reason: string,
    kind?: ScrappaOutageKind,
    extra?: { stage?: ScrappaUnavailableError["stage"]; durationMs?: number },
  ) {
    const resolved = kind ?? classifyScrappaOutage(status, reason);
    const label =
      resolved === "session"
        ? "Scrappa Google oturumu yok"
        : "Scrappa geçici upstream";
    super(`${label} (${reason || status})`);
    this.name = "ScrappaUnavailableError";
    this.status = status;
    this.reason = reason;
    this.kind = resolved;
    this.stage = extra?.stage;
    this.durationMs = extra?.durationMs;
  }
}

/** Gövde/reason: gerçek oturum kopması mı? */
export function isScrappaSessionReason(reason: string) {
  return /cookie_session|request_exhausted|oturum|validating|api[_\s-]?key/i.test(
    reason,
  );
}

export function classifyScrappaOutage(
  status: number,
  reason: string,
): ScrappaOutageKind {
  if (isScrappaSessionReason(reason)) return "session";
  if (status === 502 || status === 503 || status === 410) return "transient";
  if (/unavailable/i.test(reason)) return "transient";
  return "session";
}

/** 200 gövdesinde oturum/unavailable — dur. */
function isUpstreamOutage(reason: string) {
  return /unavailable|cookie_session|request_exhausted|oturum/i.test(reason);
}

function sleepMs(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Cloudflare bot imzasını yumuşat — istek gövdesi/parametreler aynı. */
function scrappaHeaders(apiKey: string): HeadersInit {
  return {
    Accept: "application/json",
    "x-api-key": apiKey,
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  };
}

export type ScrappaOneWay = {
  origin: string;
  destination: string;
  date: string;
  price: number;
  currency: string;
  airline?: string;
  stops?: number;
  durationMin?: number;
  selfTransfer?: boolean;
  bookingToken?: string;
  airlineCode?: string;
  flightNumber?: string;
  /** Gidiş-dönüş: kaçıncı en ucuz gidişle paket bulundu (1 = en ucuz). */
  outboundTry?: number;
};

/** Kalkış İstanbul (IST/SAW) ya da Ankara (ESB) ise şehir varıştır; dönüşte kalkış. */
function trackedCity(origin: string, destination: string) {
  if (origin === "IST" || origin === "SAW" || origin === "ESB") return destination;
  return origin;
}

function firstText(...vals: unknown[]) {
  for (const v of vals) {
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  return undefined;
}

function iataAirline(...vals: unknown[]) {
  for (const v of vals) {
    if (typeof v !== "string") continue;
    const t = v.trim().toUpperCase();
    if (/^[A-Z0-9]{2}$/.test(t)) return t;
    const m = t.match(/^([A-Z0-9]{2})\s*\d/);
    if (m) return m[1];
  }
  return undefined;
}

function bookingIdentity(best: ScrappaFlight) {
  const leg = best.legs?.[0];
  const token = firstText(best.booking_token, best.bookingToken, best.token);
  const airlineCode = iataAirline(
    best.airline_code,
    best.airline,
    leg?.airline_code,
    leg?.airline,
    firstText(best.flight_number, leg?.flight_number),
  );
  let flightNumber = firstText(
    best.flight_number,
    leg?.flight_number,
    leg?.number,
  );
  if (flightNumber && airlineCode && flightNumber.toUpperCase().startsWith(airlineCode)) {
    flightNumber = flightNumber.slice(airlineCode.length).replace(/^\s+/, "");
  }
  flightNumber = flightNumber?.replace(/\s+/g, "");
  return { token, airlineCode, flightNumber };
}

function toFare(
  input: { origin: string; destination: string; date: string },
  best: ScrappaFlight,
): ScrappaOneWay {
  const stops = flightStops(best);
  const id = bookingIdentity(best);
  return {
    origin: input.origin,
    destination: input.destination,
    date: input.date,
    price: best.price!,
    currency: "USD",
    airline:
      firstText(
        best.airline_name,
        best.airline,
        best.legs?.[0]?.airline_name,
        best.legs?.[0]?.airline,
        id.airlineCode,
      ) || id.airlineCode,
    stops: stops ?? undefined,
    durationMin: best.total_duration_minutes,
    selfTransfer: flightSelfTransfer(best) || undefined,
    bookingToken: id.token,
    airlineCode: id.airlineCode,
    flightNumber: id.flightNumber,
  };
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function numPrice(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v) && v > 0 && v < 50_000) {
    return v;
  }
  if (typeof v === "string" && /^\d+(\.\d+)?$/.test(v.trim())) {
    const n = Number(v);
    if (n > 0 && n < 50_000) return n;
  }
  return null;
}

/** Sadece o uçuşun satıcı toplamı — dip/insights/tek yön rakamına dokunma. */
function optionTotal(opt: unknown): number | null {
  const o = asRecord(opt);
  if (!o) return null;
  const together = asRecord(o.together);
  const booking = asRecord(o.booking);
  for (const v of [
    o.price,
    o.total_price,
    o.totalPrice,
    together?.price,
    together?.total_price,
    booking?.price,
  ]) {
    const n = numPrice(v);
    if (n != null) return n;
  }
  return null;
}

function fareOptionTotals(fareOptions: unknown): number[] {
  const lists: unknown[][] = [];
  if (Array.isArray(fareOptions)) lists.push(fareOptions);
  const rec = asRecord(fareOptions);
  if (rec) {
    for (const key of ["fare_options", "options", "bookings", "booking_options"]) {
      const v = rec[key];
      if (Array.isArray(v)) lists.push(v);
    }
  }
  const out: number[] = [];
  for (const list of lists) {
    for (const item of list) {
      const n = optionTotal(item);
      if (n != null) out.push(n);
    }
  }
  return out;
}

/**
 * Google En ucuz = aynı uçuşun en ucuz satıcısı (95→91 Kiwi).
 * JSON’daki 70$ “tipik/dip” değil. Listeye göre en fazla %15 altı.
 */
export async function scrappaCheapestBookingPrice(input: {
  origin: string;
  destination: string;
  departureDate: string;
  listPrice: number;
  bookingToken?: string;
  airlineCode?: string;
  flightNumber?: string;
}): Promise<{ price: number }> {
  const apiKey = process.env.SCRAPPA_API_KEY?.trim();
  const token = input.bookingToken?.trim();
  const airline = input.airlineCode?.trim();
  const flightNumber = input.flightNumber?.trim();
  if (!apiKey || !token || !airline || !flightNumber) {
    return { price: input.listPrice };
  }

  const params = new URLSearchParams({
    booking_token: token,
    origin: input.origin,
    destination: input.destination,
    departure_date: input.departureDate,
    airline,
    flight_number: flightNumber,
    currency: "USD",
    hl: "tr",
    gl: "tr",
  });

  const res = await fetch(
    `https://scrappa.co/api/flights/booking-details?${params}`,
    {
      headers: scrappaHeaders(apiKey),
      cache: "no-store",
    },
  );
  if (res.status === 503) {
    const json = await readScrappaJson(res);
    const reason =
      json.last_failure_reason ||
      json.failed_stage ||
      json.error ||
      json.message ||
      "booking_details_unavailable";
    throw new ScrappaUnavailableError(503, reason);
  }
  if (!res.ok) return { price: input.listPrice };
  try {
    const json = (await res.json()) as { fare_options?: unknown };
    const prices = fareOptionTotals(json.fare_options);
    const floor = input.listPrice * 0.85;
    const sellers = prices.filter(
      (p) => p >= floor && p <= input.listPrice + 0.5,
    );
    if (sellers.length === 0) return { price: input.listPrice };
    return { price: Math.min(...sellers) };
  } catch (err) {
    if (err instanceof ScrappaUnavailableError) throw err;
    return { price: input.listPrice };
  }
}

async function readScrappaJson(res: Response) {
  const text = await res.text();
  try {
    return JSON.parse(text) as {
      flights?: ScrappaFlight[];
      error?: string;
      message?: string;
      failed_stage?: string;
      last_failure_reason?: string;
    };
  } catch {
    return { error: text.slice(0, 200) };
  }
}

/** Tek yön en ucuz — sort_by=cheapest. Sayı USD (TRY etiketi yalan). */
export async function scrappaOneWay(input: {
  origin: string;
  destination: string;
  date: string;
}): Promise<ScrappaOneWay | null> {
  const apiKey = process.env.SCRAPPA_API_KEY?.trim();
  if (!apiKey) throw new Error("SCRAPPA_API_KEY eksik");
  const city = trackedCity(input.origin, input.destination);
  const maxStops = maxStopsForDest(city);

  const params = new URLSearchParams({
    origin: input.origin,
    destination: input.destination,
    departure_date: input.date,
    currency: "USD",
    hl: "tr",
    gl: "tr",
    sort_by: "cheapest",
    max_stops: scrappaMaxStopsParam(city),
  });

  let lastStatus = 0;
  let lastReason = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(
      `https://scrappa.co/api/flights/one-way?${params}`,
      {
        headers: scrappaHeaders(apiKey),
        cache: "no-store",
      },
    );
    lastStatus = res.status;
    const json = await readScrappaJson(res);
    lastReason =
      json.last_failure_reason ||
      json.failed_stage ||
      json.error ||
      json.message ||
      "";

    if (res.status === 429) {
      await sleepMs(2000 * attempt);
      continue;
    }
    // 502/503: üst katman transient pause/circuit — burada tekrar basma.
    if (res.status === 503 || res.status === 502 || isUpstreamOutage(lastReason)) {
      throw new ScrappaUnavailableError(res.status, lastReason);
    }
    if (!res.ok) {
      throw new Error(`Scrappa one-way HTTP ${res.status}: ${lastReason}`);
    }
    if (json.error || json.message?.toLowerCase().includes("error")) {
      throw new Error(json.error || json.message || "Scrappa one-way hata");
    }
    const best = pickCheapest(json.flights ?? [], maxStops);
    if (!best || typeof best.price !== "number") return null;
    return toFare(input, best);
  }
  throw new ScrappaUnavailableError(
    lastStatus,
    lastReason || "retry_exhausted",
  );
}

function isCompletedFare(f: ScrappaFlight) {
  if (f.price_type === "round_trip_starting") return false;
  if (f.itinerary_complete === true || f.price_type === "round_trip_total") return true;
  return (
    typeof f.price === "number" &&
    f.price > 0 &&
    f.price_type == null &&
    f.itinerary_complete == null
  );
}

/** Gidiş-dönüş paket — Scrappa v2. "Şundan başlar" satırı fiyat değil; jetonu aynı cevapta 2. adıma gider. */
export async function scrappaRoundTrip(input: {
  origin: string;
  destination: string;
  departureDate: string;
  returnDate: string;
  /** En ucuz gidişin paketi yoksa sıradaki gidişler. Tavan yoksa varsayılan 1, tavan varsa 3. */
  outboundTries?: number;
  /** Bu USD ve altındaki başlangıç fiyatları 2. adıma gider. Üstü için yeni arama açılmaz. */
  startingCapUsd?: number;
  /** Her Scrappa isteğinde (outbound / complete) çağrılır — sayaç için. */
  onCall?: (stage: "outbound" | "complete") => void;
}): Promise<ScrappaOneWay | null> {
  const apiKey = process.env.SCRAPPA_API_KEY?.trim();
  if (!apiKey) throw new Error("SCRAPPA_API_KEY eksik");
  const maxStops = maxStopsForDest(input.destination);
  const startingCapUsd =
    typeof input.startingCapUsd === "number" && input.startingCapUsd > 0
      ? input.startingCapUsd
      : null;
  const outboundTries = Math.max(
    1,
    Math.floor(input.outboundTries ?? (startingCapUsd != null ? 3 : 1)),
  );

  const params = new URLSearchParams({
    origin: input.origin,
    destination: input.destination,
    departure_date: input.departureDate,
    return_date: input.returnDate,
    currency: "USD",
    hl: "tr",
    gl: "tr",
    sort_by: "cheapest",
    max_stops: scrappaMaxStopsParam(input.destination),
  });

  async function fetchV2(
    p: URLSearchParams,
    stage: "outbound" | "complete",
  ) {
    let lastStatus = 0;
    let lastReason = "";
    const t0 = Date.now();
    for (let attempt = 1; attempt <= 3; attempt++) {
      input.onCall?.(stage);
      const res = await fetch(
        `https://scrappa.co/api/flights/v2/round-trip?${p}`,
        {
          headers: scrappaHeaders(apiKey!),
          cache: "no-store",
        },
      );
      lastStatus = res.status;
      const json = await readScrappaJson(res);
      lastReason =
        json.last_failure_reason ||
        json.failed_stage ||
        json.error ||
        json.message ||
        "";
      const durationMs = Date.now() - t0;
      if (res.status === 429) {
        await sleepMs(2000 * attempt);
        continue;
      }
      if (
        res.status === 503 ||
        res.status === 502 ||
        res.status === 410 ||
        isUpstreamOutage(lastReason)
      ) {
        console.log(
          JSON.stringify({
            tag: "scrappa-rt",
            stage,
            status: res.status,
            durationMs,
            reason: lastReason.slice(0, 120),
            route: `${input.origin}-${input.destination}`,
            dates: `${input.departureDate}/${input.returnDate}`,
          }),
        );
        throw new ScrappaUnavailableError(res.status, lastReason, undefined, {
          stage,
          durationMs,
        });
      }
      if (!res.ok) {
        throw new Error(`Scrappa round-trip HTTP ${res.status}: ${lastReason}`);
      }
      if (json.error || json.message?.toLowerCase().includes("error")) {
        throw new Error(json.error || json.message || "Scrappa round-trip hata");
      }
      console.log(
        JSON.stringify({
          tag: "scrappa-rt",
          stage,
          status: res.status,
          durationMs,
          route: `${input.origin}-${input.destination}`,
          dates: `${input.departureDate}/${input.returnDate}`,
        }),
      );
      return json;
    }
    throw new ScrappaUnavailableError(
      lastStatus,
      lastReason || "retry_exhausted",
      undefined,
      { stage, durationMs: Date.now() - t0 },
    );
  }

  const outJson = await fetchV2(params, "outbound");
  const outbounds = (outJson.flights ?? []).filter(
    (f) => typeof f.departure_token === "string" && f.departure_token.length > 0,
  );
  const ranked = rankCheapest(outbounds, maxStops)
    .filter(
      (f) =>
        startingCapUsd == null ||
        (typeof f.price === "number" && f.price <= startingCapUsd),
    )
    .slice(0, outboundTries);
  let bestFare: ScrappaOneWay | null = null;
  let completedOne = false;
  for (let i = 0; i < ranked.length; i++) {
    const token = ranked[i]!.departure_token?.trim();
    if (!token) continue;
    if (completedOne) await sleepMs(15_000);
    completedOne = true;
    params.set("departure_token", token);
    const totalJson = await fetchV2(params, "complete");
    const completes = (totalJson.flights ?? []).filter(isCompletedFare);
    const best = pickCheapest(completes, maxStops);
    if (!best || typeof best.price !== "number") continue;
    const fare: ScrappaOneWay = {
      ...toFare(
        {
          origin: input.origin,
          destination: input.destination,
          date: input.departureDate,
        },
        best,
      ),
      outboundTry: i + 1,
    };
    if (!bestFare || fare.price < bestFare.price) bestFare = fare;
  }
  return bestFare;
}
