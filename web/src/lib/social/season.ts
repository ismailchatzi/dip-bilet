/**
 * Türkiye tatil / sezon takvimi — tanıtım ajanı "şu an hangi dönemdeyiz" diye bakar.
 * Dini bayram tarihleri Diyanet takvimine göre (2027: Ramazan 9–11 Mart, Kurban 16–19 Mayıs).
 * Her yıl sonunda bir sonraki yılın bayramları eklenmeli.
 */
export type CalendarEvent = { name: string; start: string; end: string; note?: string };

export const TR_EVENTS: CalendarEvent[] = [
  { name: "Yılbaşı", start: "2026-12-31", end: "2027-01-01" },
  { name: "Okulların yarıyıl tatili", start: "2027-01-23", end: "2027-02-07", note: "aileler ve öğrenciler için 2 hafta; tarih tahmini, MEB takvimiyle teyit" },
  { name: "Sevgililer Günü", start: "2027-02-14", end: "2027-02-14", note: "çift kaçamağı" },
  { name: "Ramazan Bayramı", start: "2027-03-09", end: "2027-03-11", note: "arefe 8 Mart; izinle 9 güne çıkabiliyor" },
  { name: "23 Nisan", start: "2027-04-23", end: "2027-04-23" },
  { name: "1 Mayıs", start: "2027-05-01", end: "2027-05-01" },
  { name: "Kurban Bayramı", start: "2027-05-16", end: "2027-05-19", note: "arefe 15 Mayıs; 19 Mayıs ile çakışıyor; izinle 9 gün" },
  { name: "Okulların yaz tatili", start: "2027-06-26", end: "2027-09-12", note: "yaz tatili sezonu" },
  { name: "15 Temmuz", start: "2027-07-15", end: "2027-07-15" },
  { name: "30 Ağustos", start: "2027-08-30", end: "2027-08-30" },
  { name: "29 Ekim Cumhuriyet Bayramı", start: "2027-10-29", end: "2027-10-29" },
  { name: "Okulların ara tatili", start: "2027-11-15", end: "2027-11-19", note: "tahmini; MEB takvimiyle teyit" },
  { name: "Yılbaşı", start: "2027-12-31", end: "2028-01-01" },
  { name: "Ramazan Bayramı", start: "2028-02-26", end: "2028-02-28", note: "tahmini; Diyanet takvimiyle teyit" },
  { name: "Kurban Bayramı", start: "2028-05-04", end: "2028-05-07", note: "tahmini; Diyanet takvimiyle teyit" },
];

function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

/** Bugünden itibaren 120 gün içindeki olaylar, kaç gün kaldığıyla. */
export function upcomingEvents(todayIso: string, horizonDays = 120) {
  return TR_EVENTS.map((e) => ({ ...e, inDays: daysBetween(todayIso, e.start) }))
    .filter((e) => e.inDays >= -1 && e.inDays <= horizonDays)
    .sort((a, b) => a.inDays - b.inDays);
}

export function calendarContext(todayIso: string) {
  const list = upcomingEvents(todayIso);
  if (list.length === 0) return "Önümüzdeki 4 ayda özel bir tatil yok.";
  return list
    .map((e) => `- ${e.name}: ${e.start}${e.end !== e.start ? ` – ${e.end}` : ""} (${e.inDays} gün sonra)${e.note ? ` — ${e.note}` : ""}`)
    .join("\n");
}

export function trDateLong(iso: string) {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(d);
}
