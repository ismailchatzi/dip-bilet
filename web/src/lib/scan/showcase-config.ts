/**
 * Vitrin motoru — production locks (manual_initial v1).
 * benchmark_mode: synthetic_rt_candidate (ileride verified_rt).
 */

import { hubKey, splitHubKey } from "@/lib/scan/hubs";

export type DealBadge = "MUTLAK_FIRSAT" | "SEZONLUK_DIP";

export type BenchmarkMode = "synthetic_rt_candidate" | "verified_rt";

export type RouteLane = "balkan_vizesiz" | "schengen_avrupa" | "tropik_uzakdogu";

export type HardFloorEntry = {
  floor: number;
  version: string;
  source: "manual_initial_heuristic";
};

/** Kartta üstü çizili (Standart) — her zaman eşikten yüksek: max(baz, eşik) × 1.10 */
export const STRIKE_RATIO = 1.1;

/**
 * Standart asla eşiğin altında olmaz.
 * preferredBase = medyan / Google avg (varsa); yoksa yalnız eşik × 1.10.
 */
export function strikeFromThreshold(
  uiThreshold: number,
  preferredBase?: number | null,
): number {
  const t = Number.isFinite(uiThreshold) && uiThreshold > 0 ? uiThreshold : 0;
  const b =
    typeof preferredBase === "number" &&
    Number.isFinite(preferredBase) &&
    preferredBase > 0
      ? preferredBase
      : 0;
  const base = Math.max(t, b);
  return Math.round(base * STRIKE_RATIO);
}

/** Snapshot kart: averagePrice (Standart) < threshold ise düzelt. */
export function clampDealStrikePrices<
  T extends { averagePrice?: number; thresholdPrice?: number; price?: number; discountPercent?: number },
>(deal: T): T {
  const thr = deal.thresholdPrice;
  const avg = deal.averagePrice;
  if (typeof thr !== "number" || !(thr > 0)) return deal;
  if (typeof avg === "number" && avg >= thr) return deal;
  const strike = strikeFromThreshold(thr, avg);
  const price = deal.price;
  const discountPercent =
    typeof price === "number" && strike > 0
      ? Math.round(((strike - price) / strike) * 100)
      : deal.discountPercent;
  return { ...deal, averagePrice: strike, discountPercent };
}

/** Google Deals: avg × 0.75 altı (hard floor yoksa) */
export const GOOGLE_AVG_GATE = 0.75;

export const BENCHMARK_MODE: BenchmarkMode = "synthetic_rt_candidate";

export const HARD_FLOORS: Record<string, HardFloorEntry> = {
  TIA: { floor: 110, version: "v1.0", source: "manual_initial_heuristic" },
  SJJ: { floor: 120, version: "v1.0", source: "manual_initial_heuristic" },
  SKP: { floor: 115, version: "v1.0", source: "manual_initial_heuristic" },
  BEG: { floor: 135, version: "v1.0", source: "manual_initial_heuristic" },
  TBS: { floor: 110, version: "v1.0", source: "manual_initial_heuristic" },
  GYD: { floor: 140, version: "v1.0", source: "manual_initial_heuristic" },
  SSH: { floor: 120, version: "v1.0", source: "manual_initial_heuristic" },
  ATH: { floor: 100, version: "v1.0", source: "manual_initial_heuristic" },
  BUD: { floor: 135, version: "v1.0", source: "manual_initial_heuristic" },
  VIE: { floor: 145, version: "v1.0", source: "manual_initial_heuristic" },
  SOF: { floor: 115, version: "v1.0", source: "manual_initial_heuristic" },
  PRG: { floor: 150, version: "v1.0", source: "manual_initial_heuristic" },
  FCO: { floor: 150, version: "v1.0", source: "manual_initial_heuristic" },
  VCE: { floor: 145, version: "v1.0", source: "manual_initial_heuristic" },
  MXP: { floor: 150, version: "v1.0", source: "manual_initial_heuristic" },
  MUC: { floor: 155, version: "v1.0", source: "manual_initial_heuristic" },
  BER: { floor: 140, version: "v1.0", source: "manual_initial_heuristic" },
  FRA: { floor: 150, version: "v1.0", source: "manual_initial_heuristic" },
  AMS: { floor: 165, version: "v1.0", source: "manual_initial_heuristic" },
  CDG: { floor: 170, version: "v1.0", source: "manual_initial_heuristic" },
  MAD: { floor: 165, version: "v1.0", source: "manual_initial_heuristic" },
  BCN: { floor: 160, version: "v1.0", source: "manual_initial_heuristic" },
  LTN: { floor: 175, version: "v1.0", source: "manual_initial_heuristic" },
  DXB: { floor: 200, version: "v1.0", source: "manual_initial_heuristic" },
  HKT: { floor: 580, version: "v1.0", source: "manual_initial_heuristic" },
  MLE: { floor: 620, version: "v1.0", source: "manual_initial_heuristic" },
  DPS: { floor: 680, version: "v1.0", source: "manual_initial_heuristic" },
  BKK: { floor: 500, version: "v1.0", source: "manual_initial_heuristic" },
};

const BALKAN_VIZESIZ = new Set([
  "TIA",
  "SJJ",
  "SKP",
  "BEG",
  "TBS",
  "GYD",
  "SSH",
  "SOF",
  "DXB",
]);

/** Uzak hat: sezonluk kapı 0.82, örneklem 30 / 7 gün (remote-targets şehirleri dahil). */
const TROPIK = new Set([
  "HKT", "MLE", "DPS", "BKK",
  "JFK", "EWR", "LAX", "MIA", "GRU", "SYD",
  "HND", "NRT", "ICN", "KUL", "SIN", "HKG",
]);

export function routeLaneForDest(destCode: string): RouteLane {
  const c = splitHubKey(destCode).code;
  if (TROPIK.has(c)) return "tropik_uzakdogu";
  if (BALKAN_VIZESIZ.has(c)) return "balkan_vizesiz";
  return "schengen_avrupa";
}

export function gateRatioForDest(destCode: string): number {
  switch (routeLaneForDest(destCode)) {
    case "balkan_vizesiz":
      return 0.7;
    case "tropik_uzakdogu":
      return 0.82;
    default:
      return 0.75;
  }
}

/**
 * Ankara (ESB) kalkışlı Standart / eşik — kullanıcının verdiği değerler (2026-12-24).
 * [Standart, eşik] USD gidiş-dönüş, eşik ekran fiyatına uygulanır. Anahtar "ESB:BER".
 */
export const ANKARA_STANDARD_THRESHOLD: Record<string, [number, number]> = {
  VIE: [197, 130],
  FRA: [248, 187],
  BER: [226, 145],
  AMS: [289, 230],
  MUC: [247, 185],
  BCN: [227, 175],
  CDG: [281, 190],
  BUD: [113, 85],
  MAD: [243, 185],
  DUS: [162, 110],
  GYD: [189, 146],
  LTN: [219, 163],
  DXB: [321, 200],
  BEG: [230, 199],
  TBS: [192, 140],
  SSH: [168, 153],
  TAS: [338, 252],
  VKO: [370, 230],
  DOH: [463, 405],
};

function ankaraTable(index: 0 | 1): Record<string, number> {
  return Object.fromEntries(
    Object.entries(ANKARA_STANDARD_THRESHOLD).map(([code, pair]) => [
      hubKey("ESB", code),
      pair[index],
    ]),
  );
}

/**
 * Elle verilen eşikler (v2, 2026-10-08): fiyat ≤ eşik ise vitrin, üstü hiçbir yoldan
 * (sezonluk / Google ortalaması / eski kart snapshot'ı) girmez.
 */
export const MANUAL_THRESHOLDS: Record<string, number> = {
  ...ankaraTable(1),
  AUH: 180,
  AKX: 200,
  KSY: 70,
  ALC: 205,
  BER: 125,
  AER: 300,
  BEG: 140,
  AGP: 200,
  FCO: 170,
  VIE: 120,
  BIO: 183,
  AMM: 220,
  BRE: 140,
  CIT: 220,
  JED: 130,
  BHX: 180,
  BLQ: 180,
  NCE: 160,
  MUC: 140,
  MRS: 165,
  BUD: 100,
  DMM: 220,
  SJJ: 110,
  PMO: 190,
  VLC: 190,
  ALA: 200,
  EDI: 200,
  BSL: 115,
  MLH: 115,
  CAI: 150,
  LTN: 140,
  SKP: 110,
  SKD: 300,
  VCE: 180,
  PRG: 120,
  OVB: 1400,
  OTP: 90,
  JMK: 130,
  CDG: 150,
  VAN: 100,
  MSR: 100,
  DUB: 160,
  BRS: 170,
  GZT: 70,
  GRU: 1050,
  SYD: 1100,
  BJV: 90,
  KYA: 80,
  BRI: 210,
  PVG: 540,
  SHA: 540,
  BAH: 240,
  BJL: 530,
  CTA: 190,
  BGW: 155,
  KCM: 70,
  BRU: 130,
  CRL: 130,
  ATH: 93,
  CMN: 240,
  AJI: 110,
  SVX: 325,
  LIS: 180,
  SVQ: 180,
  NAP: 170,
  MNL: 500,
  SKG: 70,
  HRG: 120,
  DPS: 600,
  NBO: 350,
  ECN: 65,
  DEL: 330,
  BOM: 340,
  PEK: 550,
  PKX: 550,
  CAN: 490,
  KUL: 440,
  LAX: 560,
  NRT: 640,
  HND: 640,
  TYO: 640,
  ICN: 470,
  SEL: 470,
  KIX: 660,
  ITM: 660,
  CPT: 790,
  HAM: 130,
  NUE: 140,
  RTM: 170,
  TFU: 450,
  CTU: 450,
  EZE: 1140,
  AEP: 1140,
  ZNZ: 560,
  HER: 105,
};

export function strictThresholdUsd(destCode: string): number | null {
  return MANUAL_THRESHOLDS[destCode.trim().toUpperCase()] ?? null;
}

/**
 * Geçici elle Standart (üstü çizili, USD) — fiyat verisi olmayan şehirler.
 * Medyan / Google ortalaması gibi gerçek referans varsa o kullanılır.
 */
export const MANUAL_STANDARDS: Record<string, number> = {
  LIS: 252,
  SVQ: 252,
  NAP: 245,
  MNL: 700,
  NBO: 503,
  ECN: 89,
  DEL: 490,
  BOM: 498,
  PEK: 790,
  PKX: 790,
  CAN: 750,
  KUL: 650,
  LAX: 744,
  NRT: 861,
  HND: 861,
  TYO: 861,
  ICN: 652,
  SEL: 652,
  KIX: 890,
  ITM: 890,
  CPT: 1181,
  HAM: 206,
  NUE: 219,
  RTM: 243,
  TFU: 680,
  CTU: 680,
  EZE: 1289,
  AEP: 1289,
  GRU: 1269,
  SYD: 1370,
  MRS: 246,
  SKD: 355,
  OTP: 115,
  JMK: 240,
  ZNZ: 740,
  HER: 162,
};

export function manualStandardUsd(destCode: string): number | null {
  return MANUAL_STANDARDS[destCode.trim().toUpperCase()] ?? null;
}

/** Sabit Standart (USD) — medyan / Google avg / kart snapshot'ını her zaman ezer. */
export const FIXED_STANDARDS: Record<string, number> = {
  ...ankaraTable(0),
  SKP: 140,
  GRU: 1269,
  SYD: 1370,
  MRS: 246,
  SKD: 355,
  OTP: 115,
  JMK: 240,
  ICN: 652,
  SEL: 652,
  TYO: 861,
};

export function fixedStandardUsd(destCode: string): number | null {
  return FIXED_STANDARDS[destCode.trim().toUpperCase()] ?? null;
}

/** deal-display BOOKING_DISPLAY_FACTOR ile aynı olmalı (döngüsel import yüzünden kopya). */
const STRICT_DISPLAY_FACTOR = 0.97;

/**
 * Elle eşik ekranda görünen fiyata uygulanır: floor(ham × 0.97) ≤ eşik.
 * Ham fiyatla karşılaştırmak için en yüksek geçerli ham fiyat.
 */
export function strictRawCapUsd(destCode: string): number | null {
  const threshold = strictThresholdUsd(destCode);
  if (threshold == null) return null;
  return (threshold + 1) / STRICT_DISPLAY_FACTOR - 1e-6;
}

export function hardFloorUsd(destCode: string): number | null {
  const code = destCode.trim().toUpperCase();
  return strictThresholdUsd(code) ?? HARD_FLOORS[code]?.floor ?? null;
}

/** Sezonluk kapı için minimum sentetik RT aday sayısı (heuristic). */
export function minSampleForDest(destCode: string): number {
  return routeLaneForDest(destCode) === "tropik_uzakdogu" ? 30 : 50;
}

/** Tek taramada şişmeyi önlemek: en az bu kadar farklı gidiş günü. */
export function minDistinctOutboundForDest(destCode: string): number {
  return routeLaneForDest(destCode) === "tropik_uzakdogu" ? 7 : 10;
}
