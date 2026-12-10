/**
 * Rematch + booking — one-way gibi kaldığı yerden (cron drain her 4 dk).
 * Oturum/502 kopunca pause; cron devam eder. Abort = bitiş değil.
 */
import { notifyNewDeals } from "@/lib/notify-new-deals";
import { patchJobVerified, patchScanBoard, readScanBoard } from "@/lib/scan/board";
import { foldShowcase } from "@/lib/scan/deal-archive";
import {
  dealDateChoices,
  dealWithDateChoice,
  foldOneCardPerCity,
  isUnverifiedOneWaySum,
} from "@/lib/deal-display";
import {
  applyBookingToDeal,
  cardFromPending,
  destCodeFromDeal,
  foldAutoAndManual,
  isGoogleDeal,
  isManualDeal,
  matchDestFromDb,
  type RtPending,
} from "@/lib/scan/scrappa-match";
import { jobFromPayload, normalizeQueue } from "@/lib/scan/scrappa-job";
import {
  SCRAPPA_BOOKING_MAX_ATTEMPTS,
  SCRAPPA_PHASE_BREATHER_MS,
  SCRAPPA_REMATCH_CIRCUIT_PAUSE_MS,
  SCRAPPA_SESSION_CIRCUIT_AFTER,
  SCRAPPA_SESSION_SOFT_PAUSE_MS,
  SCRAPPA_TRANSIENT_PAUSE_MS,
} from "@/lib/scan/scrappa-schedule";
import {
  obsObservedAtGteTodayTr,
  type ScrappaObsWindow,
} from "@/lib/scan/scrappa-horizon";
import { SCRAPPA_DESTINATIONS } from "@/lib/scan/scrappa-targets";
import { currentLane } from "@/lib/scan/scrappa-lane";
import {
  ScrappaUnavailableError,
  type ScrappaOutageKind,
} from "@/lib/providers/scrappa";
import type {
  Deal,
  DealsPayload,
  ScrappaQueueItem,
  ScrappaRematchJob,
} from "@/lib/types";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { MatchObsFilter } from "@/lib/scan/scrappa-match";

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function obsFilterFromJob(job: ScrappaRematchJob): MatchObsFilter | undefined {
  if (
    !job.obsObservedAtGte &&
    !job.obsObservedAtLt &&
    !job.obsOutboundDateGte &&
    !job.obsOutboundDateLte
  ) {
    return undefined;
  }
  return {
    observedAtGte: job.obsObservedAtGte,
    observedAtLt: job.obsObservedAtLt,
    outboundDateGte: job.obsOutboundDateGte,
    outboundDateLte: job.obsOutboundDateLte,
  };
}

function applyObsWindow(
  job: ScrappaRematchJob,
  window?: ScrappaObsWindow | MatchObsFilter | null,
): ScrappaRematchJob {
  if (!window) return job;
  return {
    ...job,
    obsObservedAtGte: window.observedAtGte ?? job.obsObservedAtGte,
    obsObservedAtLt: window.observedAtLt ?? job.obsObservedAtLt,
    obsOutboundDateGte: window.outboundDateGte ?? job.obsOutboundDateGte,
    obsOutboundDateLte: window.outboundDateLte ?? job.obsOutboundDateLte,
  };
}

export function rematchJobFromPayload(
  deals: DealsPayload | null | undefined,
): ScrappaRematchJob | null {
  if (!deals) return null;
  return currentLane() === "b"
    ? (deals.scrappaRematchJobB ?? null)
    : (deals.scrappaRematchJob ?? null);
}

function rematchDestList(job: ScrappaRematchJob) {
  const allow = job.destCodes?.filter(Boolean);
  if (!allow?.length) return SCRAPPA_DESTINATIONS;
  const set = new Set(allow);
  return SCRAPPA_DESTINATIONS.filter((d) => set.has(d.code));
}

export function isRematchJobFresh(
  job: ScrappaRematchJob | null,
  maxAgeMs = 20 * 1000,
) {
  if (!job || job.status !== "running") return false;
  if (job.pausedUntil && Date.parse(job.pausedUntil) > Date.now()) return true;
  const t = Date.parse(job.heartbeatAt);
  if (!Number.isFinite(t)) return false;
  return Date.now() - t < maxAgeMs;
}

export function isRematchJobStale(
  job: ScrappaRematchJob | null,
  maxAgeMs = 15 * 60 * 1000,
) {
  if (!job || job.status !== "running") return true;
  if (job.pausedUntil && Date.parse(job.pausedUntil) > Date.now()) return false;
  const t = Date.parse(job.heartbeatAt);
  if (!Number.isFinite(t)) return true;
  return Date.now() - t > maxAgeMs;
}

/** Yalnız gerçek oturum kopması streak/circuit’e girer — çıplak 502 değil. */
function isHardSessionOutageMessage(msg?: string) {
  return Boolean(
    msg &&
      /cookie_session|request_exhausted|oturum yok|validating|API key/i.test(
        msg,
      ),
  );
}

function pauseJob(
  job: ScrappaRematchJob,
  lastError: string,
  kind: ScrappaOutageKind = "session",
): ScrappaRematchJob {
  const now = new Date().toISOString();
  const prev = job.sessionFailStreak ?? 0;

  if (kind === "transient") {
    const streak = prev + 1;
    // Arka arkaya 7× çıplak 502 → 5 dk, sonra sayaç sıfır (sonsuz 5 dk tuzağı yok).
    if (streak >= SCRAPPA_SESSION_CIRCUIT_AFTER) {
      return {
        ...job,
        heartbeatAt: now,
        lastError,
        sessionFailStreak: 0,
        pausedUntil: new Date(
          Date.now() + SCRAPPA_REMATCH_CIRCUIT_PAUSE_MS,
        ).toISOString(),
      };
    }
    return {
      ...job,
      heartbeatAt: now,
      lastError,
      sessionFailStreak: streak,
      pausedUntil: new Date(Date.now() + SCRAPPA_TRANSIENT_PAUSE_MS).toISOString(),
    };
  }

  const sessionOutage = isHardSessionOutageMessage(lastError);
  const sessionFailStreak = sessionOutage ? prev + 1 : 0;
  const pauseMs =
    sessionOutage && sessionFailStreak >= SCRAPPA_SESSION_CIRCUIT_AFTER
      ? SCRAPPA_REMATCH_CIRCUIT_PAUSE_MS
      : SCRAPPA_SESSION_SOFT_PAUSE_MS;
  return {
    ...job,
    heartbeatAt: now,
    lastError,
    sessionFailStreak:
      sessionOutage && sessionFailStreak >= SCRAPPA_SESSION_CIRCUIT_AFTER
        ? 0
        : sessionFailStreak,
    pausedUntil: new Date(Date.now() + pauseMs).toISOString(),
  };
}

export async function saveRematchJob(
  admin: SupabaseClient,
  job: ScrappaRematchJob | null,
) {
  const key = currentLane() === "b" ? "scrappaRematchJobB" : "scrappaRematchJob";
  return patchJobVerified(admin, key, job, () => writeRematchJob(admin, job));
}

async function writeRematchJob(
  admin: SupabaseClient,
  job: ScrappaRematchJob | null,
) {
  const board = await readScanBoard(admin);
  const deals = board.deals;
  if (!deals) {
    return patchScanBoard(admin, {
      deals: {
        source: "cache",
        fetchedAt: new Date().toISOString(),
        departure: "İstanbul (IST / SAW)",
        deals: [],
        archive: [],
        scrappaRematchJob: job ?? undefined,
        scrappaRematchJobB: undefined,
      },
    });
  }
  const lane = currentLane();
  return patchScanBoard(admin, {
    deals:
      lane === "b"
        ? { ...deals, scrappaRematchJobB: job ?? undefined }
        : { ...deals, scrappaRematchJob: job ?? undefined },
  });
}

type DeferredRt = NonNullable<ScrappaRematchJob["deferredRt"]>[number];

/** Bu süreden eski erteleme dünden kalmadır; denenmez. */
const DEFERRED_MAX_AGE_MS = 12 * 60 * 60 * 1000;

/** Ertelenen adayları gözlem penceresiyle ekler. Tekrar turunda düşen aday yeniden ertelenmez. */
function mergeDeferred(
  job: ScrappaRematchJob,
  items: Omit<DeferredRt, "obs">[],
): DeferredRt[] {
  const list = [...(job.deferredRt ?? [])];
  if (job.onlyPairs) return list;
  const keyOf = (d: Omit<DeferredRt, "obs">) =>
    `${d.destCode}|${d.outboundDate}|${d.returnDate}`;
  for (const item of items) {
    if (list.some((d) => keyOf(d) === keyOf(item))) continue;
    list.push({ ...item, obs: obsFilterFromJob(job) });
  }
  return list;
}

function liveDeferred(job: ScrappaRematchJob | null | undefined) {
  return (job?.deferredRt ?? []).filter(
    (d) => Date.now() - Date.parse(d.deferUntil) < DEFERRED_MAX_AGE_MS,
  );
}

/** Rematch boşta ve bekleme süresi dolmuş ertelenen aday var mı? */
export function hasDueDeferredRt(job: ScrappaRematchJob | null | undefined) {
  if (!job || rematchNeedsWorker(job)) return false;
  return liveDeferred(job).some((d) => Date.parse(d.deferUntil) <= Date.now());
}

/** Vadesi gelen ilk şehrin ertelenen tarihleri için tek seferlik rematch başlatır. */
export async function startDeferredRetry(
  admin: SupabaseClient,
  job: ScrappaRematchJob,
) {
  const live = liveDeferred(job);
  const first = live.find((d) => Date.parse(d.deferUntil) <= Date.now());
  if (!first) return;
  const now = Date.now();
  const batch = live.filter(
    (d) =>
      d.destCode === first.destCode &&
      d.obs?.observedAtGte === first.obs?.observedAtGte &&
      Date.parse(d.deferUntil) <= now,
  );
  const onlyPairs = batch.map((d) => `${d.outboundDate}|${d.returnDate}`);
  console.log(`rematch: ertelenen aday tekrar deneniyor ${first.destCode}`, onlyPairs);
  await startRematchJob(admin, {
    force: true,
    notify: true,
    destCodes: [first.destCode],
    obs: first.obs,
    onlyPairs,
    deferredRt: live.filter((d) => !batch.includes(d)),
  });
}

function pendingRecord(
  job: ScrappaRematchJob,
): NonNullable<ScrappaRematchJob["pendingByDest"]> {
  return { ...(job.pendingByDest ?? {}) };
}

function pendingList(
  job: ScrappaRematchJob,
  code: string,
): RtPending[] {
  return pendingRecord(job)[code] ?? [];
}

/** Booking kuyruğunda hâlâ kalem olan şehirler (rematch dest listesiyle kesişen). */
export function rematchBookingBacklog(job: ScrappaRematchJob | null | undefined) {
  if (!job) return [] as string[];
  const allow = new Set(rematchDestList(job).map((d) => d.code));
  return Object.keys(job.pendingByDest ?? {}).filter(
    (code) => allow.has(code) && (job.pendingByDest?.[code]?.length ?? 0) > 0,
  );
}

export function hasRematchBookingBacklog(
  job: ScrappaRematchJob | null | undefined,
) {
  return rematchBookingBacklog(job).length > 0;
}

/** Drain / uzak hat / tick: rematch worker ister (canlı veya idle+booking kuyruğu). */
export function rematchNeedsWorker(
  job: ScrappaRematchJob | null | undefined,
) {
  if (!job) return false;
  if (job.status === "running") return true;
  return job.status === "idle" && hasRematchBookingBacklog(job);
}

/** Idle + pending booking kalıntısını silmeden running/booking’e al (baştan RT yok). */
export async function resumeRematchBooking(
  admin: SupabaseClient,
  job: ScrappaRematchJob,
): Promise<ScrappaRematchJob> {
  const backlog = rematchBookingBacklog(job);
  const cities = rematchDestList(job);
  const first = cities.findIndex((d) => backlog.includes(d.code));
  const now = new Date().toISOString();
  const next: ScrappaRematchJob = {
    ...job,
    status: "running",
    phase: "booking",
    destIndex: first >= 0 ? first : 0,
    bookingItemIndex: 0,
    bookingAttempt: 0,
    bookingBreatherDone: true,
    heartbeatAt: now,
    pausedUntil: undefined,
    lastError: undefined,
    sessionFailStreak: 0,
  };
  await saveRematchJob(admin, next);
  console.log("rematch: booking resume", {
    pending: backlog,
    destIndex: next.destIndex,
  });
  return next;
}

/** Bu turun tarihleri (booking sonrası fiyat dahil) aynı tarihli eski kaydı ezer. */
export function cityCardWithFresh(prev: Deal[], fresh: Deal | null): Deal | undefined {
  if (!fresh) return foldOneCardPerCity(prev)[0];
  const freshTrips = new Set(
    dealDateChoices(fresh).map((c) => dealWithDateChoice(fresh, c).id),
  );
  const older = prev
    .flatMap((d) => dealDateChoices(d).map((c) => dealWithDateChoice(d, c)))
    .filter((t) => !freshTrips.has(t.id))
    .map((t) => ({ ...t, dateOptions: undefined }));
  return foldOneCardPerCity([...older, fresh])[0];
}

/**
 * Vitrin: şehir başına önceki Scrappa kartı + bu turun doğrulananları tek kartta.
 * Eski tarihler diğer tarihlere iner; hero/10 gün kuralı okumada (promoteFreshHeroDeal).
 * Bu tur hero çıkmazsa önceki kart kalır.
 */
function buildScrappaCards(
  job: ScrappaRematchJob,
  previous: Deal[],
): Deal[] {
  const prevByCity = new Map<string, Deal[]>();
  for (const deal of previous) {
    if (isGoogleDeal(deal) || isManualDeal(deal)) continue;
    const code = destCodeFromDeal(deal);
    if (!code) continue;
    const list = prevByCity.get(code) ?? [];
    list.push(deal);
    prevByCity.set(code, list);
  }

  const cards: Deal[] = [];
  const doneCodes = new Set<string>();
  const cities = rematchDestList(job);
  const processedUpTo = job.phase === "rt" ? job.destIndex : cities.length;

  for (let i = 0; i < cities.length; i++) {
    const code = cities[i]!.code;
    if (doneCodes.has(code)) continue;
    const fresh = i < processedUpTo ? cardFromPending(pendingList(job, code)) : null;
    const card = cityCardWithFresh(prevByCity.get(code) ?? [], fresh);
    if (card) cards.push(card);
    doneCodes.add(code);
  }
  for (const [code, list] of prevByCity) {
    if (doneCodes.has(code)) continue;
    const card = foldOneCardPerCity(list)[0];
    if (card) cards.push(card);
    doneCodes.add(code);
  }
  return cards;
}

async function foldRematchProgress(
  admin: SupabaseClient,
  job: ScrappaRematchJob,
  opts?: { notify?: boolean },
): Promise<{ ok: boolean; count: number; error?: string; live: Deal[] }> {
  const board = await readScanBoard(admin);
  const previous = board.deals?.deals ?? [];
  const googleKept = previous.filter(isGoogleDeal);
  const manualKept = previous.filter(isManualDeal);
  const scrappaCards = buildScrappaCards(job, previous);
  const collapsed = foldAutoAndManual(
    board.deals?.deals,
    scrappaCards,
    googleKept,
    manualKept,
  ).filter((d) => !isUnverifiedOneWaySum(d));
  const { payload, live, previousLive } = foldShowcase(board.deals, collapsed);
  const saved = await patchScanBoard(admin, {
    deals:
      currentLane() === "b"
        ? { ...payload, scrappaRematchJobB: job }
        : { ...payload, scrappaRematchJob: job },
  });
  if (!saved.ok) return { ok: false, count: 0, error: saved.error, live: [] };
  if (opts?.notify) {
    await notifyNewDeals(admin, previousLive, live);
  }
  return { ok: true, count: live.length, live };
}

/**
 * Yeni rematch işi veya force ile sıfırdan.
 * Canlı rematch varken force yoksa skip.
 */
export async function startRematchJob(
  admin: SupabaseClient,
  opts?: {
    force?: boolean;
    notify?: boolean;
    skipBreather?: boolean;
    continueQueue?: ScrappaQueueItem[];
    destCodes?: string[];
    partnerChunk?: number;
    /** Yoksa yalnız bugün TR yazımları (tarihçe rematch yok). */
    obs?: ScrappaObsWindow | MatchObsFilter | null;
    onlyPairs?: string[];
    /** Verilmezse önceki işin bekleyen ertelenenleri taşınır. */
    deferredRt?: ScrappaRematchJob["deferredRt"];
  },
): Promise<{
  ok: boolean;
  skipped?: string;
  job?: ScrappaRematchJob;
}> {
  const board = await readScanBoard(admin);
  const current = rematchJobFromPayload(board.deals);
  const oneWay = jobFromPayload(board.deals);
  const now = new Date().toISOString();

  if (
    oneWay?.status === "running" &&
    !oneWay.halted &&
    !opts?.force
  ) {
    const t = Date.parse(oneWay.heartbeatAt);
    const fresh =
      Number.isFinite(t) && Date.now() - t <= 15 * 60 * 1000;
    if (fresh) {
      return { ok: false, skipped: "tarama sürüyor", job: current ?? undefined };
    }
  }

  if (
    current?.status === "running" &&
    !opts?.force &&
    !isRematchJobStale(current)
  ) {
    return { ok: false, skipped: "rematch sürüyor", job: current };
  }

  // force=true bile booking kuyruğunu silme — yeni RT eski hero booking'i ezerdi
  if (current && hasRematchBookingBacklog(current)) {
    const resumed = await resumeRematchBooking(admin, current);
    console.log("rematch: start iptal — önce booking backlog", {
      pending: rematchBookingBacklog(resumed),
    });
    return { ok: true, skipped: "booking-backlog", job: resumed };
  }

  const obs =
    opts?.obs === null
      ? undefined
      : (opts?.obs ?? {
          observedAtGte: obsObservedAtGteTodayTr(),
        });

  let job: ScrappaRematchJob = {
    status: "running",
    phase: "rt",
    destIndex: 0,
    bookingItemIndex: 0,
    heartbeatAt: now,
    startedAt: now,
    pausedUntil: undefined,
    sessionFailStreak: 0,
    lastError: undefined,
    continueQueue: normalizeQueue(opts?.continueQueue ?? []),
    notify: opts?.notify !== false,
    rtBreatherDone: opts?.skipBreather === true,
    bookingBreatherDone: false,
    pendingByDest: {},
    destCodes: opts?.destCodes,
    partnerChunk: opts?.partnerChunk,
    rtVerifyAttempt: 0,
    onlyPairs: opts?.onlyPairs,
    deferredRt: opts?.deferredRt ?? liveDeferred(current),
  };
  job = applyObsWindow(job, obs);
  await saveRematchJob(admin, job);
  console.log("rematch: job başladı (RT fazı, drain ile devam)", {
    destCodes: job.destCodes?.length ?? "all",
    obsObservedAtGte: job.obsObservedAtGte,
    obsOutbound: job.obsOutboundDateGte
      ? `${job.obsOutboundDateGte}..${job.obsOutboundDateLte}`
      : undefined,
  });
  return { ok: true, job };
}

/**
 * Tek adım: bir şehir RT veya booking paket(ler)i.
 * Drain / tick her çağrıda bir adım ilerler.
 */
export async function runRematchTick(
  admin: SupabaseClient,
  opts?: { force?: boolean },
): Promise<{
  ok: boolean;
  running: boolean;
  paused?: boolean;
  skipped?: string;
  phase?: "rt" | "booking";
  dest?: string;
  count?: number;
  lastError?: string;
  pausedUntil?: string;
  finished?: boolean;
  continueQueue?: ScrappaQueueItem[];
  partnerChunk?: number;
}> {
  const board = await readScanBoard(admin);
  let initial = rematchJobFromPayload(board.deals);
  // idle + booking kalıntısı: drain/tick “rematch yok” sanıp çıkmasın
  if (initial && initial.status === "idle" && hasRematchBookingBacklog(initial)) {
    initial = await resumeRematchBooking(admin, initial);
  }
  if (!initial || initial.status !== "running") {
    return { ok: true, running: false, skipped: "rematch yok" };
  }
  let job: ScrappaRematchJob = initial;

  const pausedUntil = job.pausedUntil ? Date.parse(job.pausedUntil) : 0;
  if (Number.isFinite(pausedUntil) && pausedUntil > Date.now()) {
    return {
      ok: true,
      running: true,
      paused: true,
      skipped: job.lastError || "Scrappa bekleniyor",
      pausedUntil: job.pausedUntil,
      phase: job.phase,
    };
  }

  if (!opts?.force && isRematchJobFresh(job)) {
    return {
      ok: true,
      running: true,
      skipped: "dilim çalışıyor",
      phase: job.phase,
    };
  }

  // RT nefes (yalnız faz başı) — sleep yerine pause (drain */4 devam eder)
  if (job.phase === "rt" && !job.rtBreatherDone) {
    const until = new Date(Date.now() + SCRAPPA_PHASE_BREATHER_MS).toISOString();
    console.log(
      `rematch: one-way sonrası ${SCRAPPA_PHASE_BREATHER_MS / 1000}s nefes`,
    );
    job = {
      ...job,
      rtBreatherDone: true,
      heartbeatAt: new Date().toISOString(),
      pausedUntil: until,
      lastError: "faz nefes",
    };
    await saveRematchJob(admin, job);
    return {
      ok: true,
      running: true,
      paused: true,
      skipped: "faz nefes",
      pausedUntil: until,
      phase: "rt",
    };
  }

  if (job.phase === "rt") {
    if (job.destIndex >= rematchDestList(job).length) {
      job = {
        ...job,
        phase: "booking",
        destIndex: 0,
        bookingItemIndex: 0,
        bookingBreatherDone: false,
        heartbeatAt: new Date().toISOString(),
        lastError: undefined,
        sessionFailStreak: 0,
        pausedUntil: undefined,
      };
      await saveRematchJob(admin, job);
      console.log("rematch: RT bitti → booking fazı");
      return {
        ok: true,
        running: true,
        phase: "booking",
        skipped: "faz geçişi",
      };
    }

    const dest = rematchDestList(job)[job.destIndex]!;
    try {
      console.log(
        `rematch RT ${dest.code} attempt>=${job.rtVerifyAttempt ?? 0}`,
      );
      const matched = await matchDestFromDb(admin, dest, {
        withBooking: false,
        rematchMode: true,
        obs: obsFilterFromJob(job),
        startAttempt: job.rtVerifyAttempt ?? 0,
        onlyPairs: job.onlyPairs,
        seedPending: pendingList(job, dest.code),
        onSessionOk: async () => {
          if ((job.sessionFailStreak ?? 0) === 0 && !job.lastError) return;
          job = {
            ...job,
            sessionFailStreak: 0,
            lastError: undefined,
            heartbeatAt: new Date().toISOString(),
          };
          await saveRematchJob(admin, job);
          console.log(`rematch: oturum 200 @${dest.code} — streak sıfır`);
        },
        onAttemptDone: async ({ attempts, pending: cityPending, deferred }) => {
          const pending = pendingRecord(job);
          if (cityPending.length > 0) pending[dest.code] = cityPending;
          else delete pending[dest.code];
          const deferredRt = mergeDeferred(job, deferred ? [deferred] : []);
          job = {
            ...job,
            rtVerifyAttempt: attempts,
            pendingByDest: pending,
            deferredRt,
            heartbeatAt: new Date().toISOString(),
          };
          await saveRematchJob(admin, job);
        },
      });
      console.log(`rematch RT ${dest.code} scrappa=${matched.card ? 1 : 0}`);
      const pending = pendingRecord(job);
      if (matched.pending.length > 0) {
        pending[dest.code] = matched.pending;
      } else {
        delete pending[dest.code];
      }
      const deferredRt = mergeDeferred(job, matched.deferred);
      job = {
        ...job,
        destIndex: job.destIndex + 1,
        rtVerifyAttempt: 0,
        pendingByDest: pending,
        deferredRt,
        heartbeatAt: new Date().toISOString(),
        lastError: undefined,
        sessionFailStreak: 0,
        pausedUntil: undefined,
      };
      await saveRematchJob(admin, job);
      await foldRematchProgress(admin, job, { notify: true });
      return {
        ok: true,
        running: true,
        phase: "rt",
        dest: dest.code,
        count: matched.card ? 1 : 0,
      };
    } catch (err) {
      if (!(err instanceof ScrappaUnavailableError)) throw err;
      const msg = err instanceof Error ? err.message : "unavailable";
      console.log(`rematch RT pause @${dest.code}: ${msg}`);
      // onAttemptDone progress yazdıysa board'dan taze job al
      const fresh = rematchJobFromPayload((await readScanBoard(admin)).deals);
      if (fresh) job = fresh;
      job = pauseJob(job, msg, err.kind);
      await saveRematchJob(admin, job);
      return {
        ok: true,
        running: true,
        paused: true,
        phase: "rt",
        dest: dest.code,
        lastError: msg,
        pausedUntil: job.pausedUntil,
      };
    }
  }

  // —— booking ——
  if (!job.bookingBreatherDone) {
    const until = new Date(Date.now() + SCRAPPA_PHASE_BREATHER_MS).toISOString();
    console.log(
      `rematch: booking öncesi ${SCRAPPA_PHASE_BREATHER_MS / 1000}s nefes`,
    );
    job = {
      ...job,
      bookingBreatherDone: true,
      heartbeatAt: new Date().toISOString(),
      pausedUntil: until,
      lastError: "faz nefes",
    };
    await saveRematchJob(admin, job);
    return {
      ok: true,
      running: true,
      paused: true,
      skipped: "faz nefes",
      pausedUntil: until,
      phase: "booking",
    };
  }

  // Boş / bitmiş pending şehirleri atla (bitmişse kalıntıyı sil)
  while (job.destIndex < rematchDestList(job).length) {
    const code = rematchDestList(job)[job.destIndex]!.code;
    const list = pendingList(job, code);
    const itemIndex = job.bookingItemIndex ?? 0;
    if (list.length === 0 || itemIndex >= list.length) {
      const pending = pendingRecord(job);
      delete pending[code];
      job = {
        ...job,
        destIndex: job.destIndex + 1,
        bookingItemIndex: 0,
        pendingByDest: pending,
        heartbeatAt: new Date().toISOString(),
      };
      continue;
    }
    break;
  }

  if (job.destIndex >= rematchDestList(job).length) {
    const backlog = rematchBookingBacklog(job);
    if (backlog.length > 0) {
      // destIndex sona dayandı ama pending duruyor → başa sar (bugün yaşanan kopma)
      const cities = rematchDestList(job);
      const first = cities.findIndex((d) => backlog.includes(d.code));
      console.log("rematch: booking pending kaldı — destIndex sıfır", {
        pending: backlog,
        from: job.destIndex,
        to: first >= 0 ? first : 0,
      });
      job = {
        ...job,
        status: "running",
        phase: "booking",
        destIndex: first >= 0 ? first : 0,
        bookingItemIndex: 0,
        bookingAttempt: 0,
        heartbeatAt: new Date().toISOString(),
        pausedUntil: undefined,
        lastError: undefined,
      };
      await saveRematchJob(admin, job);
      return {
        ok: true,
        running: true,
        phase: "booking",
        skipped: "booking pending rewind",
      };
    }

    const continueQueue = normalizeQueue(job.continueQueue);
    const finished: ScrappaRematchJob = {
      ...job,
      status: "idle",
      pendingByDest: {},
      onlyPairs: undefined,
      heartbeatAt: new Date().toISOString(),
      pausedUntil: undefined,
      lastError: undefined,
      sessionFailStreak: 0,
      continueQueue: [],
    };
    await saveRematchJob(admin, finished);
    const folded = await foldRematchProgress(admin, finished, {
      notify: job.notify !== false,
    });
    console.log("rematch: booking bitti", { count: folded.count });
    return {
      ok: folded.ok,
      running: false,
      finished: true,
      phase: "booking",
      count: folded.count,
      continueQueue,
      partnerChunk: job.partnerChunk,
      lastError: folded.error,
    };
  }

  const dest = rematchDestList(job)[job.destIndex]!;
  const list = [...pendingList(job, dest.code)];
  const itemIndex = job.bookingItemIndex ?? 0;
  const item = list[itemIndex]!;

  const advanceBooking = async (deal: Deal | null) => {
    if (deal) {
      list[itemIndex] = { deal, booking: undefined };
    } else {
      list.splice(itemIndex, 1);
    }

    const nextItemIndex = deal ? itemIndex + 1 : itemIndex;
    let nextDest = job.destIndex;
    let nextBooking = nextItemIndex;
    let cityDone = false;
    if (deal && nextItemIndex >= list.length) {
      nextDest = job.destIndex + 1;
      nextBooking = 0;
      cityDone = true;
    } else if (!deal) {
      // silindi: aynı index’te sonraki eleman
      nextBooking = itemIndex;
      if (itemIndex >= list.length) {
        nextDest = job.destIndex + 1;
        nextBooking = 0;
        cityDone = true;
      }
    }

    const pending = pendingRecord(job);
    // Şehir bittiğinde kalıntı bırakma — yoksa idle@booking + dolu pending tuzağı
    if (cityDone || list.length === 0) delete pending[dest.code];
    else pending[dest.code] = list;

    job = {
      ...job,
      destIndex: nextDest,
      bookingItemIndex: nextBooking,
      bookingAttempt: 0,
      pendingByDest: pending,
      heartbeatAt: new Date().toISOString(),
      lastError: undefined,
      sessionFailStreak: 0,
      pausedUntil: undefined,
    };
    await saveRematchJob(admin, job);
    await foldRematchProgress(admin, job, { notify: true });
    return {
      ok: true,
      running: true,
      phase: "booking" as const,
      dest: dest.code,
      count: deal ? 1 : 0,
    };
  };

  try {
    console.log(
      `rematch booking ${dest.code} [${itemIndex + 1}/${list.length}]`,
    );
    const deal = await applyBookingToDeal(item, {
      onSessionOk: async () => {
        if ((job.sessionFailStreak ?? 0) === 0 && !job.lastError) return;
        job = {
          ...job,
          sessionFailStreak: 0,
          lastError: undefined,
          heartbeatAt: new Date().toISOString(),
        };
        await saveRematchJob(admin, job);
        console.log(`rematch: oturum 200 booking @${dest.code} — streak sıfır`);
      },
    });
    return await advanceBooking(deal);
  } catch (err) {
    if (!(err instanceof ScrappaUnavailableError)) throw err;
    const msg = err instanceof Error ? err.message : "unavailable";
    const attempts = (job.bookingAttempt ?? 0) + 1;
    if (attempts >= SCRAPPA_BOOKING_MAX_ATTEMPTS) {
      console.log(
        `rematch booking skip @${dest.code}: ${attempts}× ${msg} — RT fiyatıyla geçildi`,
      );
      return await advanceBooking(item.deal);
    }
    console.log(
      `rematch booking pause @${dest.code} (${attempts}/${SCRAPPA_BOOKING_MAX_ATTEMPTS}): ${msg}`,
    );
    job = { ...pauseJob(job, msg, err.kind), bookingAttempt: attempts };
    await saveRematchJob(admin, job);
    return {
      ok: true,
      running: true,
      paused: true,
      phase: "booking",
      dest: dest.code,
      lastError: msg,
      pausedUntil: job.pausedUntil,
    };
  }
}

/** Sync / elle: job başlat + bitene kadar tick (pause’larda bekler). */
export async function runRematchToCompletion(
  admin: SupabaseClient,
  opts?: {
    force?: boolean;
    notify?: boolean;
    skipBreather?: boolean;
    continueQueue?: ScrappaQueueItem[];
    destCodes?: string[];
    partnerChunk?: number;
    obs?: ScrappaObsWindow | MatchObsFilter | null;
  },
): Promise<{
  ok: boolean;
  count: number;
  error?: string;
  aborted?: boolean;
}> {
  const started = await startRematchJob(admin, {
    force: opts?.force !== false,
    notify: opts?.notify,
    skipBreather: opts?.skipBreather,
    continueQueue: opts?.continueQueue,
    destCodes: opts?.destCodes,
    partnerChunk: opts?.partnerChunk,
    obs: opts?.obs,
  });
  if (!started.ok && started.skipped === "rematch sürüyor") {
    // Mevcut işe yapış
  } else if (!started.ok) {
    return { ok: false, count: 0, error: started.skipped };
  }

  let lastCount = 0;
  for (;;) {
    const step = await runRematchTick(admin, { force: true });
    if (typeof step.count === "number") lastCount = step.count;
    if (step.finished) {
      return { ok: step.ok, count: step.count ?? lastCount, error: step.lastError };
    }
    if (!step.running) {
      const board = await readScanBoard(admin);
      return {
        ok: true,
        count: board.deals?.deals?.length ?? lastCount,
      };
    }
    if (step.paused && step.pausedUntil) {
      const wait = Date.parse(step.pausedUntil) - Date.now();
      await sleep(Math.max(5_000, wait));
      continue;
    }
    await sleep(50);
  }
}
