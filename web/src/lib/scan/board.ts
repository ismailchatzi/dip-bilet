import type { SupabaseClient } from "@supabase/supabase-js";
import { dealDestCode } from "@/lib/deal-display";
import { hasDestPhotos } from "@/lib/destination-photos";
import type { CityFaresPayload } from "@/lib/scan/city-cache";
import {
  mergeCityLows,
  mergeShowcaseDeals,
  nextSuppressedDestCodes,
} from "@/lib/scan/deal-archive";
import { DEPARTURE_LABEL } from "@/lib/scan/routes";
import {
  mergeSeenDestinations,
  unionSeenDestinationRows,
} from "@/lib/scan/seen-destinations";
import type { Deal, DealsPayload, ScrappaJob, ScrappaRematchJob } from "@/lib/types";

/** Yerel / Pexels varken Google encrypted-tbn thumbnail kalmasın. */
function preferLocalPhotos(deals: Deal[] | undefined): Deal[] | undefined {
  if (!deals) return deals;
  return deals.map((d) => {
    const code = dealDestCode(d);
    if (hasDestPhotos(code) || hasDestPhotos(d.destination)) {
      return d.photoUrl ? { ...d, photoUrl: undefined } : d;
    }
    return d;
  });
}

export type ScanBoard = {
  deals: DealsPayload | null;
  cityFares: CityFaresPayload | null;
  updatedAt: string | null;
};

const EMPTY_DEALS: DealsPayload = {
  source: "cache",
  fetchedAt: new Date(0).toISOString(),
  departure: DEPARTURE_LABEL,
  deals: [],
  archive: [],
};

export function emptyDealsPayload(): DealsPayload {
  return { ...EMPTY_DEALS, fetchedAt: new Date().toISOString() };
}

export async function readScanBoard(
  client: SupabaseClient,
): Promise<ScanBoard> {
  const { data, error } = await client
    .from("scan_board")
    .select("deals, city_fares, updated_at")
    .eq("id", 1)
    .maybeSingle();

  if (error || !data) {
    return { deals: null, cityFares: null, updatedAt: null };
  }

  return {
    deals: (data.deals as DealsPayload | null) ?? null,
    cityFares: (data.city_fares as CityFaresPayload | null) ?? null,
    updatedAt: data.updated_at ?? null,
  };
}

function newerByHeartbeat<T extends { heartbeatAt: string }>(
  a?: T | null,
  b?: T | null,
) {
  if (!a) return b ?? undefined;
  if (!b) return a;
  return Date.parse(a.heartbeatAt) >= Date.parse(b.heartbeatAt) ? a : b;
}

function newerScrappaJob(a?: ScrappaJob | null, b?: ScrappaJob | null) {
  return newerByHeartbeat(a, b);
}

function newerRematchJob(
  a?: ScrappaRematchJob | null,
  b?: ScrappaRematchJob | null,
) {
  return newerByHeartbeat(a, b);
}

const PATCH_MAX_ATTEMPTS = 12;

/**
 * Cron: sadece güncellenen parçayı yazar, diğerini korur.
 *
 * A, B, uzak hat ve Google Deals aynı satıra yazıyor. Eskiden "oku → birleştir →
 * üstüne yaz" arasında başka biri yazarsa onun yazdığı kayboluyordu (23 Ara:
 * B'nin günlük işi silindi, B bütün gün taramadı). Artık yazım yalnız satır
 * okuduğumuzdan beri değişmediyse geçer (updated_at eşleşmesi); değiştiyse
 * yeniden okuyup yeniden birleştirir.
 */
export async function patchScanBoard(
  admin: SupabaseClient,
  patch: {
    deals?: DealsPayload;
    cityFares?: CityFaresPayload;
  },
): Promise<{ ok: boolean; error?: string }> {
  for (let attempt = 1; attempt <= PATCH_MAX_ATTEMPTS; attempt++) {
    const latest = await readScanBoard(admin);
    const row = buildPatchedRow(latest, patch);
    if (!latest.updatedAt) {
      const { error } = await admin
        .from("scan_board")
        .upsert(row, { onConflict: "id" });
      if (error) return { ok: false, error: error.message };
      return { ok: true };
    }
    const { data, error } = await admin
      .from("scan_board")
      .update(row)
      .eq("id", 1)
      .eq("updated_at", latest.updatedAt)
      .select("id");
    if (error) return { ok: false, error: error.message };
    if (data && data.length > 0) return { ok: true };
    // Araya başka yazım girdi: yeniden oku, yeniden birleştir.
    await new Promise((r) =>
      setTimeout(r, 40 + Math.floor(Math.random() * 120 * attempt)),
    );
  }
  console.warn("scan_board: yazım çakışması sürdü — bu yazım atlandı");
  return { ok: false, error: "scan_board yazım çakışması" };
}

function buildPatchedRow(
  latest: ScanBoard,
  patch: {
    deals?: DealsPayload;
    cityFares?: CityFaresPayload;
  },
) {
  const current = latest;
  const incoming = patch.deals;
  const deals = incoming
    ? {
        ...incoming,
        googleDealsFetchedAt:
          incoming.googleDealsFetchedAt ??
          latest.deals?.googleDealsFetchedAt ??
          current.deals?.googleDealsFetchedAt,
        scrappaJob: newerScrappaJob(
          incoming.scrappaJob,
          newerScrappaJob(latest.deals?.scrappaJob, current.deals?.scrappaJob),
        ),
        scrappaRematchJob: newerRematchJob(
          incoming.scrappaRematchJob,
          newerRematchJob(
            latest.deals?.scrappaRematchJob,
            current.deals?.scrappaRematchJob,
          ),
        ),
        scrappaJobB: newerScrappaJob(
          incoming.scrappaJobB,
          newerScrappaJob(latest.deals?.scrappaJobB, current.deals?.scrappaJobB),
        ),
        scrappaRematchJobB: newerRematchJob(
          incoming.scrappaRematchJobB,
          newerRematchJob(
            latest.deals?.scrappaRematchJobB,
            current.deals?.scrappaRematchJobB,
          ),
        ),
        // fetchedAt yenisi kazanırdı → eksik anlık görüntü tüm vitrini eziyordu.
        // Şehir birleşimi: çakışan yazımlarda kart kaybı olmasın.
        suppressedDestCodes: nextSuppressedDestCodes(
          latest.deals?.suppressedDestCodes,
          incoming.suppressedDestCodes,
          incoming.deals,
        ),
        deals: preferLocalPhotos(
          mergeShowcaseDeals(
            latest.deals?.deals,
            incoming.deals,
            nextSuppressedDestCodes(
              latest.deals?.suppressedDestCodes,
              incoming.suppressedDestCodes,
              incoming.deals,
            ),
          ),
        ),
        archive: preferLocalPhotos(
          mergeShowcaseDeals(latest.deals?.archive, incoming.archive),
        ),
        // Rekor kaybolmasın: eski sürüm yazıcılar alanı düşürse de birleşir.
        cityLows: mergeCityLows(
          current.deals?.cityLows,
          latest.deals?.cityLows,
          incoming.cityLows,
          incoming.deals,
          incoming.archive,
        ),
        // Katalog küçülmesin: önceki board + gelen payload birleşir.
        seenDestinations: mergeSeenDestinations(
          unionSeenDestinationRows(
            current.deals?.seenDestinations,
            latest.deals?.seenDestinations,
            incoming.seenDestinations,
          ),
          [...(incoming.deals ?? []), ...(incoming.archive ?? [])],
          incoming.fetchedAt,
        ),
      }
    : current.deals;
  return {
    id: 1,
    deals,
    city_fares: patch.cityFares ?? current.cityFares,
    updated_at: new Date().toISOString(),
  };
}

type JobKey = "scrappaJob" | "scrappaJobB" | "scrappaRematchJob" | "scrappaRematchJobB";

/**
 * Tek satırı A, B ve Google Deals oku-yaz yapıyor; araya giren eski kopya
 * job'u ezebilir. Yazdıktan sonra oku, daha eski bir sürüm kaldıysa tekrar yaz.
 */
export async function patchJobVerified(
  admin: SupabaseClient,
  key: JobKey,
  job: { heartbeatAt: string; status: string; startedAt?: string } | null,
  write: () => Promise<{ ok: boolean; error?: string }>,
): Promise<{ ok: boolean; error?: string }> {
  let res = await write();
  if (!job) return res;
  for (let attempt = 0; res.ok && attempt < 3; attempt++) {
    const stored = (await readScanBoard(admin)).deals?.[key];
    if (stored) {
      if (Date.parse(stored.heartbeatAt) > Date.parse(job.heartbeatAt)) return res;
      if (
        stored.heartbeatAt === job.heartbeatAt &&
        stored.status === job.status &&
        stored.startedAt === job.startedAt
      ) {
        return res;
      }
    }
    console.warn(`scan_board: ${key} ezildi — tekrar yazılıyor (${attempt + 1})`);
    await new Promise((r) => setTimeout(r, 150 + attempt * 250));
    res = await write();
  }
  return res;
}
