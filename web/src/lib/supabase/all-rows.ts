/** PostgREST tek sorguda en fazla ~1000 satır döner; kalanı sessizce düşer. */
const PAGE = 1000;

export async function fetchAllRows<T>(
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const data: T[] = [];
  for (let from = 0; ; ) {
    const res = await page(from, from + PAGE - 1);
    if (res.error) return { data, error: res.error };
    const rows = res.data ?? [];
    if (rows.length === 0) return { data, error: null };
    data.push(...rows);
    // Sunucu sınırı PAGE'den küçükse de ilerle: kısa sayfa değil, boş sayfa bitiştir.
    from += rows.length;
  }
}
