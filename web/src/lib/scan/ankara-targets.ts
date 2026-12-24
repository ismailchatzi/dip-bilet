/**
 * Ankara (ESB) kalkışlı tarama hedefleri — 19 şehir.
 * near (gün 5–21): her gün 19 şehrin hepsi. full (gün 22–180): haftanın gününe göre.
 * B hattı İstanbul işini bitirince (akşam boşluğu) taranır; İstanbul'u geciktirmez.
 * Doha tek başına Perşembe: İstanbul en geç o gün bitiyor (değişirse günü kaydır).
 */
import type { ScrappaDestination } from "@/lib/scan/scrappa-targets";

const esb = (d: Omit<ScrappaDestination, "hub">): ScrappaDestination => ({
  ...d,
  hub: "ESB",
});

export const ANKARA_DESTINATIONS: ScrappaDestination[] = [
  esb({ code: "VIE", name: "Viyana" }),
  esb({ code: "FRA", name: "Frankfurt" }),
  esb({ code: "BER", name: "Berlin" }),
  esb({ code: "AMS", name: "Amsterdam" }),
  esb({ code: "MUC", name: "Münih" }),
  esb({ code: "BCN", name: "Barselona" }),
  esb({ code: "CDG", name: "Paris" }),
  esb({ code: "BUD", name: "Budapeşte" }),
  esb({ code: "MAD", name: "Madrid" }),
  esb({ code: "DUS", name: "Düsseldorf" }),
  esb({ code: "GYD", name: "Bakü" }),
  // İstanbul'daki gibi: şehir kodu LTN, tarama Stansted (STN).
  esb({
    code: "LTN",
    name: "Londra",
    skipPrimaryAirport: true,
    extraAirports: [{ code: "STN", origins: ["ESB"] }],
  }),
  esb({ code: "DXB", name: "Dubai" }),
  esb({ code: "BEG", name: "Belgrad" }),
  esb({ code: "TBS", name: "Tiflis" }),
  esb({ code: "SSH", name: "Şarm el Şeyh" }),
  esb({ code: "TAS", name: "Taşkent" }),
  esb({ code: "VKO", name: "Moskova" }),
  esb({ code: "DOH", name: "Doha" }),
];

/** TR haftanın günü → o günün full şehirleri. */
export const ANKARA_FULL_BY_WEEKDAY: Record<string, string[]> = {
  Sun: ["VIE", "FRA", "BER"],
  Mon: ["AMS", "MUC", "BCN"],
  Tue: ["CDG", "BUD", "MAD"],
  Wed: ["DUS", "GYD", "LTN"],
  Thu: ["DOH"],
  Fri: ["DXB", "BEG", "TBS"],
  Sat: ["SSH", "TAS", "VKO"],
};

export function trWeekday(day: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Istanbul",
    weekday: "short",
  }).format(new Date(`${day}T12:00:00+03:00`));
}

export function ankaraFullForDay(day: string): ScrappaDestination[] {
  const codes = ANKARA_FULL_BY_WEEKDAY[trWeekday(day)] ?? [];
  return codes
    .map((c) => ANKARA_DESTINATIONS.find((d) => d.code === c))
    .filter((d): d is ScrappaDestination => d != null);
}

export function findAnkaraDestination(code: string) {
  const c = code.trim().toUpperCase();
  return (
    ANKARA_DESTINATIONS.find(
      (d) => d.code === c || d.extraAirports?.some((a) => a.code === c),
    ) ?? null
  );
}
