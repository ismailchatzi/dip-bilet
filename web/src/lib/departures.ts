/** Kullanıcı kalkış tercihleri — İstanbul (IST / SAW) ve Ankara (ESB) aktif */

export type DepartureOption = {
  code: string;
  label: string;
  airports: string;
  available: boolean;
};

/** Arama kutusunda gösterilen kalkış seçenekleri */
export type DepartureSearchOption = {
  code: string;
  label: string;
  detail: string;
  available: boolean;
  keywords: string[];
};

export const DEPARTURE_SEARCH_OPTIONS: DepartureSearchOption[] = [
  {
    code: "IST",
    label: "İstanbul",
    detail: "Tüm havalimanları · IST / SAW",
    available: true,
    keywords: ["istanbul", "ist", "saw", "tüm", "havaliman", "havalimani"],
  },
  {
    code: "IST_ONLY",
    label: "İstanbul Havalimanı",
    detail: "IST",
    available: true,
    keywords: ["istanbul", "ist", "havaliman", "havalimani", "avrupa"],
  },
  {
    code: "SAW_ONLY",
    label: "İstanbul Sabiha Gökçen",
    detail: "SAW",
    available: true,
    keywords: ["istanbul", "sabiha", "saw", "gökçen", "gokcen", "anadolu"],
  },
  {
    code: "ESB",
    label: "Ankara Esenboğa",
    detail: "ESB",
    available: true,
    keywords: ["ankara", "esb", "esenboğa", "esenboga", "havaliman", "havalimani"],
  },
  {
    code: "ADB",
    label: "İzmir",
    detail: "ADB · Yakında",
    available: false,
    keywords: ["izmir", "adb"],
  },
  {
    code: "AYT",
    label: "Antalya",
    detail: "AYT · Yakında",
    available: false,
    keywords: ["antalya", "ayt"],
  },
];

export const DEPARTURE_OPTIONS: DepartureOption[] = [
  {
    code: "IST",
    label: "İstanbul",
    airports: "IST / SAW",
    available: true,
  },
  {
    code: "ESB",
    label: "Ankara Esenboğa",
    airports: "ESB",
    available: true,
  },
  {
    code: "ADB",
    label: "İzmir",
    airports: "ADB",
    available: false,
  },
  {
    code: "AYT",
    label: "Antalya",
    airports: "AYT",
    available: false,
  },
];

export const DEFAULT_DEPARTURE_CODE = "IST";

export function getDepartureOption(code: string | null | undefined) {
  const search = DEPARTURE_SEARCH_OPTIONS.find(
    (d) => d.code === code && d.available,
  );
  if (search) {
    return {
      code: search.code,
      label: search.label,
      airports: search.detail.replace(" · Yakında", ""),
      available: true,
    };
  }

  const found = DEPARTURE_OPTIONS.find((d) => d.code === code && d.available);
  return (
    found ??
    DEPARTURE_OPTIONS.find((d) => d.code === DEFAULT_DEPARTURE_CODE)!
  );
}

export function filterDepartureSearch(query: string) {
  const q = query.trim().toLocaleLowerCase("tr-TR");
  if (!q) {
    return DEPARTURE_SEARCH_OPTIONS.filter((o) => o.available);
  }
  return DEPARTURE_SEARCH_OPTIONS.filter(
    (o) =>
      o.available &&
      (o.label.toLocaleLowerCase("tr-TR").includes(q) ||
        o.detail.toLocaleLowerCase("tr-TR").includes(q) ||
        o.code.toLocaleLowerCase("tr-TR").includes(q) ||
        o.keywords.some((k) => k.includes(q) || q.includes(k))),
  );
}

export type DepartureAirport = {
  code: string;
  label: string;
};

/*
 * Profil departure_code birden fazla kalkış tutabilir: virgülle ayrılmış,
 * örn. "IST,ESB" ya da "SAW_ONLY,ESB". Tek değerli eski kayıtlar ("IST", "ESB")
 * aynen geçerli. İstanbul için en fazla bir seçenek (IST / IST_ONLY / SAW_ONLY).
 */
const ISTANBUL_TOKENS = new Set(["IST", "IST_ONLY", "SAW_ONLY"]);
const TOKEN_ORDER = DEPARTURE_SEARCH_OPTIONS.map((o) => o.code);

export function isIstanbulDepartureToken(token: string) {
  return ISTANBUL_TOKENS.has(token);
}

/** departure_code → geçerli kalkış seçenekleri (boşsa varsayılan İstanbul). */
export function parseDepartureCodes(code: string | null | undefined): string[] {
  const out: string[] = [];
  for (const raw of String(code ?? "").split(",")) {
    const t = raw.trim().toUpperCase();
    if (!DEPARTURE_SEARCH_OPTIONS.some((o) => o.code === t && o.available)) continue;
    if (out.includes(t)) continue;
    if (ISTANBUL_TOKENS.has(t) && out.some((x) => ISTANBUL_TOKENS.has(x))) continue;
    out.push(t);
  }
  if (out.length === 0) out.push(DEFAULT_DEPARTURE_CODE);
  return out.sort((a, b) => TOKEN_ORDER.indexOf(a) - TOKEN_ORDER.indexOf(b));
}

export function joinDepartureCodes(codes: string[]) {
  return parseDepartureCodes(codes.join(",")).join(",");
}

/**
 * Bir kalkışı ekle / çıkar. İstanbul seçeneği eklenirse diğer İstanbul seçeneğinin
 * yerine geçer. Son kalkış çıkarılamaz (null döner).
 */
export function toggleDepartureCode(
  current: string | null | undefined,
  token: string,
): string | null {
  const list = parseDepartureCodes(current);
  if (list.includes(token)) {
    const rest = list.filter((t) => t !== token);
    return rest.length > 0 ? rest.join(",") : null;
  }
  const base = ISTANBUL_TOKENS.has(token)
    ? list.filter((t) => !ISTANBUL_TOKENS.has(t))
    : list;
  return joinDepartureCodes([...base, token]);
}

/** Uçuş ayarlarındaki kalkış tercihlerine göre havalimanları (IST, SAW, ESB sırası). */
export function airportsFromDepartureCode(
  code: string | null | undefined,
): DepartureAirport[] {
  const codes = new Set<string>();
  for (const t of parseDepartureCodes(code)) {
    if (t === "ESB") codes.add("ESB");
    else if (t === "IST_ONLY") codes.add("IST");
    else if (t === "SAW_ONLY") codes.add("SAW");
    else {
      codes.add("IST");
      codes.add("SAW");
    }
  }
  return VITRIN_ORIGIN_AIRPORTS.filter((a) => codes.has(a.code));
}

/** Vitrin kalkış filtresi: taranan tüm havalimanları (kartlar karışık gelir). */
export const VITRIN_ORIGIN_AIRPORTS: DepartureAirport[] = [
  { code: "IST", label: "İstanbul Havalimanı" },
  { code: "SAW", label: "Sabiha Gökçen" },
  { code: "ESB", label: "Ankara Esenboğa" },
];

export function departureDisplay(code: string | null | undefined) {
  return parseDepartureCodes(code)
    .map((t) => {
      const d = getDepartureOption(t);
      return `${d.label} (${d.airports})`;
    })
    .join(" + ");
}

/** Vitrin başlığı için şehir adı (örn. İSTANBUL) */
export function departureCityHeadline(code: string | null | undefined) {
  const d = getDepartureOption(parseDepartureCodes(code)[0]);
  const isIstanbul =
    d.code === "IST" ||
    d.code === "IST_ONLY" ||
    d.code === "SAW_ONLY" ||
    d.label.toLocaleLowerCase("tr-TR").includes("istanbul");
  const city = isIstanbul ? "İstanbul" : d.code === "ESB" ? "Ankara" : d.label;
  return city.toLocaleUpperCase("tr-TR");
}
