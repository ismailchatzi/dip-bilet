/**
 * Kalkış merkezleri: İstanbul (IST + SAW) ve Ankara (ESB).
 * Ankara kartları / eşikleri / bildirimleri İstanbul'dan ayrı tutulur:
 * anahtar İstanbul'da şehir kodu ("BER"), Ankara'da "ESB:BER".
 * Bu dosya hiçbir şey import etmez (döngüsel import olmasın).
 */

export type DepartureHub = "IST" | "ESB";

export const HUB_AIRPORTS: Record<DepartureHub, readonly string[]> = {
  IST: ["IST", "SAW"],
  ESB: ["ESB"],
};

export function hubOfAirport(code: string | null | undefined): DepartureHub {
  return (code ?? "").trim().toUpperCase() === "ESB" ? "ESB" : "IST";
}

export function isHubAirport(hub: DepartureHub, code: string) {
  return HUB_AIRPORTS[hub].includes(code.trim().toUpperCase());
}

/** Şehir kodu → merkez anahtarı: IST "BER", ESB "ESB:BER". */
export function hubKey(hub: DepartureHub, code: string) {
  const c = code.trim().toUpperCase();
  if (!c || hub === "IST") return c;
  return `${hub}:${c}`;
}

/** "ESB:BER" → { hub: "ESB", code: "BER" }; "BER" → IST. */
export function splitHubKey(key: string): { hub: DepartureHub; code: string } {
  const k = key.trim().toUpperCase();
  if (k.startsWith("ESB:")) return { hub: "ESB", code: k.slice(4) };
  return { hub: "IST", code: k };
}

/** Kart id'si `kaynak:VARIŞ:KALKIŞ:...` → kalkış merkezi. */
export function hubOfDealId(id: string): DepartureHub {
  return hubOfAirport(id.split(":")[2]);
}

/** Profil departure_code (IST, IST_ONLY, SAW_ONLY, ESB) → merkez. */
export function hubOfDepartureCode(code: string | null | undefined): DepartureHub {
  return (code ?? "").trim().toUpperCase() === "ESB" ? "ESB" : "IST";
}

/** Çoklu kalkış ("IST,ESB") → seçilen merkezler. Boşsa İstanbul. */
export function hubsOfDepartureCode(code: string | null | undefined): Set<DepartureHub> {
  const hubs = new Set<DepartureHub>();
  for (const raw of String(code ?? "").split(",")) {
    const t = raw.trim().toUpperCase();
    if (t) hubs.add(hubOfDepartureCode(t));
  }
  if (hubs.size === 0) hubs.add("IST");
  return hubs;
}

export function hubCityLabel(hub: DepartureHub) {
  return hub === "ESB" ? "Ankara" : "İstanbul";
}
