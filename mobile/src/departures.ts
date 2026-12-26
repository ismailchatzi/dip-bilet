/*
 * Profil departure_code — sitedeki web/src/lib/departures.ts ile aynı kurallar.
 * Birden fazla kalkış virgülle: "IST,ESB", "SAW_ONLY,ESB". Eski tekli değerler geçerli.
 * İstanbul için en fazla bir seçenek: IST (IST + SAW), IST_ONLY, SAW_ONLY.
 */

export type DepartureHub = "IST" | "ESB";

const TOKENS = ["IST", "IST_ONLY", "SAW_ONLY", "ESB"];
const ISTANBUL_TOKENS = new Set(["IST", "IST_ONLY", "SAW_ONLY"]);

export function parseDepartureCodes(code: string | null | undefined): string[] {
  const out: string[] = [];
  for (const raw of String(code ?? "").split(",")) {
    const t = raw.trim().toUpperCase();
    if (!TOKENS.includes(t) || out.includes(t)) continue;
    if (ISTANBUL_TOKENS.has(t) && out.some((x) => ISTANBUL_TOKENS.has(x))) continue;
    out.push(t);
  }
  if (out.length === 0) out.push("IST");
  return out.sort((a, b) => TOKENS.indexOf(a) - TOKENS.indexOf(b));
}

/** Seçili kalkış merkezleri (İstanbul / Ankara). */
export function departureHubs(code: string | null | undefined): Set<DepartureHub> {
  return new Set(parseDepartureCodes(code).map((t) => (t === "ESB" ? "ESB" : "IST")));
}

/**
 * Merkezi ekle / çıkar. İstanbul çıkarılırken web'den gelen IST_ONLY / SAW_ONLY da gider;
 * eklenirken "IST" (iki havalimanı). Son kalkış çıkarılamaz (null).
 */
export function toggleDepartureHub(
  code: string | null | undefined,
  hub: DepartureHub,
): string | null {
  const list = parseDepartureCodes(code);
  const isHub = (t: string) => (hub === "ESB" ? t === "ESB" : ISTANBUL_TOKENS.has(t));
  if (list.some(isHub)) {
    const rest = list.filter((t) => !isHub(t));
    return rest.length > 0 ? rest.join(",") : null;
  }
  return parseDepartureCodes([...list, hub].join(",")).join(",");
}

/** Vitrin filtresi varsayılanı: ayardaki kalkışların havalimanları (IST, SAW, ESB). */
export function originAirportsFromDepartureCode(code: string | null | undefined): string[] {
  const set = new Set<string>();
  for (const t of parseDepartureCodes(code)) {
    if (t === "ESB") set.add("ESB");
    else if (t === "IST_ONLY") set.add("IST");
    else if (t === "SAW_ONLY") set.add("SAW");
    else {
      set.add("IST");
      set.add("SAW");
    }
  }
  return ["IST", "SAW", "ESB"].filter((c) => set.has(c));
}
