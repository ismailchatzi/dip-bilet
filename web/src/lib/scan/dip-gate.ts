import type { Deal } from "@/lib/types";
import { hubKey, hubOfDealId } from "@/lib/scan/hubs";
import {
  fixedStandardUsd,
  hardFloorUsd,
  strictRawCapUsd,
} from "@/lib/scan/showcase-config";

/** Eşik anahtarı: İstanbul "BER", Ankara "ESB:BER" (eşikler ayrı). */
function destCodeOf(deal: Deal) {
  if (
    deal.id.startsWith("scrappa:") ||
    deal.id.startsWith("gdeals:") ||
    deal.id.startsWith("manual:") ||
    deal.id.startsWith("external:")
  ) {
    return hubKey(hubOfDealId(deal.id), deal.id.split(":")[1] ?? "");
  }
  return deal.destination.match(/\b([A-Z]{3})\b/)?.[1] ?? "";
}

/**
 * Vitrin fiyat kapısı — kaynak fark etmez (scrappa / gdeals / manual).
 * Elle eşikli şehirde tek kapı o eşik (ekran fiyatı); değilse snapshot thresholdPrice;
 * yoksa hard floor; ikisi de yoksa kapı yok.
 */
export function dealPriceCapUsd(deal: Deal): number | null {
  const strict = strictRawCapUsd(destCodeOf(deal));
  if (strict != null) return strict;
  const snapshot =
    typeof deal.thresholdPrice === "number" && deal.thresholdPrice > 0
      ? deal.thresholdPrice
      : null;
  if (snapshot != null) return snapshot;
  const floor = hardFloorUsd(destCodeOf(deal));
  return floor != null && floor > 0 ? floor : null;
}

export function dealFixedStandardUsd(deal: Deal): number | null {
  return fixedStandardUsd(destCodeOf(deal));
}

/** Fiyat eşiğin (veya floor’un) üstünde olamaz. */
export function passesDealThresholdGate(deal: Deal) {
  const cap = dealPriceCapUsd(deal);
  if (cap == null) return true;
  return Number.isFinite(deal.price) && deal.price > 0 && deal.price <= cap;
}

export function dropOverThresholdDeals(deals: Deal[]) {
  return deals.filter(passesDealThresholdGate);
}

/** @deprecated → passesDealThresholdGate */
export function passesScrappaDipGate(deal: Deal) {
  if (!deal.id.startsWith("scrappa:")) return true;
  return passesDealThresholdGate(deal);
}

/** @deprecated → dropOverThresholdDeals */
export function dropFailedScrappaDips(deals: Deal[]) {
  return dropOverThresholdDeals(deals);
}

/** @deprecated Prod’da da aynı kapı; localhost ayrımı kalktı. */
export function dropFailedScrappaDipsOnLocalhost(deals: Deal[]) {
  return dropOverThresholdDeals(deals);
}
