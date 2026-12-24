/**
 * Ankara (ESB) hattı — B anahtarı, B'nin günün İstanbul full + rematch işi bittikten sonra.
 *
 * Sıra: near (gün 5–21) 19 şehrin hepsi → full (gün 22–180) haftanın gününe göre
 * (ankara-targets). Gidiş + dönüş tek yön (`scrappa_oneway`, route_key "ESB>BER").
 * Her şehir bitince o şehrin o tarama gözlemleriyle doğrulama (top 3+2, aday başı 3 deneme,
 * hero bulununca dur) → final booking → vitrin (Ankara eşikleri, kart "ESB:BER" ayrı).
 * B kilidini tutar; B'nin kendi işi yeniden koşarsa bırakır. Ertesi sabah 03:30 TR'de durur
 * (03:55 kesiminden önce), yarım kalan iş taşınmaz.
 *
 * cron 2-59/4: npx tsx scripts/ankara-lane.ts
 *              npx tsx scripts/ankara-lane.ts --dry [--date 2026-12-25]
 *              npx tsx scripts/ankara-lane.ts status
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createAdminClient } from "@/lib/supabase/admin";
import { scrappaOneWay, ScrappaUnavailableError } from "@/lib/providers/scrappa";
import { foldOneCardPerCity, isUnverifiedOneWaySum } from "@/lib/deal-display";
import { notifyNewDeals } from "@/lib/notify-new-deals";
import { patchScanBoard, readScanBoard } from "@/lib/scan/board";
import { foldShowcase } from "@/lib/scan/deal-archive";
import { SCRAPPA_HALTED } from "@/lib/scan/halt";
import { insertObservations, type ObservationRow } from "@/lib/scan/observations";
import { horizonDates, legsForDest, type ScrappaWindow } from "@/lib/scan/scrappa-horizon";
import { bindLaneApiKey } from "@/lib/scan/scrappa-lane";
import {
  applyBookingToDeal,
  cardFromPending,
  destCodeFromDeal,
  matchDestFromDb,
  type MatchObsFilter,
  type RtPending,
} from "@/lib/scan/scrappa-match";
import {
  cityCardWithFresh,
  hasDueDeferredRt,
  hasRematchBookingBacklog,
} from "@/lib/scan/scrappa-rematch";
import {
  SCRAPPA_BOOKING_MAX_ATTEMPTS,
  SCRAPPA_REMATCH_502_BACKOFF_MS,
  SCRAPPA_REQUEST_GAP_MS,
  SCRAPPA_SESSION_CIRCUIT_AFTER,
  SCRAPPA_SESSION_CIRCUIT_PAUSE_MS,
  SCRAPPA_SESSION_SOFT_PAUSE_MS,
  SCRAPPA_TRANSIENT_PAUSE_MS,
} from "@/lib/scan/scrappa-schedule";
import { destCardKey, type ScrappaDestination } from "@/lib/scan/scrappa-targets";
import { acquireWorkerLock, otherLiveWorkerPid } from "@/lib/scan/scrappa-worker-lock";
import { acquireWorkerLease } from "@/lib/scan/scrappa-worker-lease";
import {
  ANKARA_DESTINATIONS,
  ankaraFullForDay,
  findAnkaraDestination,
  trWeekday,
} from "@/lib/scan/ankara-targets";
import { addDaysIso, turkeyTodayIso } from "@/lib/scan/trip-rules";
import type { Deal } from "@/lib/types";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Ankara hattının ilk günü (.env ANKARA_START_DAY=YYYY-MM-DD); yoksa hat kapalı. loadEnv'den sonra oku. */
function ankaraStartDay() {
  return process.env.ANKARA_START_DAY?.trim() || "";
}
const YIELD_CHECK_MS = 60_000;
const BREATHER_MS = 15_000;

const STATE_FILE = resolve(process.cwd(), ".ankara-lane-state.json");

type Step = "scan" | "verify" | "booking" | "publish";

type Task = { city: string; window: ScrappaWindow };

type TaskResult = {
  city: string;
  window: ScrappaWindow;
  scanned: number;
  fares: number;
  candidatesTried: number;
  hero: number | null;
  booked: number | null;
  published: boolean;
  note?: string;
};

type DeferredItem = {
  city: string;
  window: ScrappaWindow;
  outboundDate: string;
  returnDate: string;
  deferUntil: string;
  cityStartedAt: string;
};

type State = {
  day: string;
  tasks: Task[];
  taskIndex: number;
  step: Step;
  itemIndex: number;
  cityStartedAt: string;
  verifyAttempts: number;
  pending: RtPending[];
  startedAt: string;
  finishedAt?: string;
  stopReason?: string;
  done: boolean;
  requests: number;
  upstreamErrors: number;
  results: TaskResult[];
  deferred?: DeferredItem[];
};

type Item = { from: string; to: string; date: string };

function loadEnv() {
  for (const name of [".env.local", ".env"]) {
    const file = resolve(process.cwd(), name);
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const i = line.indexOf("=");
      const key = line.slice(0, i).trim();
      const val = line.slice(i + 1).trim();
      if (key && process.env[key] === undefined) process.env[key] = val;
    }
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function trMinute(now = new Date()) {
  const tr = new Date(now.getTime() + 3 * 3600_000);
  return tr.getUTCHours() * 60 + tr.getUTCMinutes();
}

function stopAtMs(day: string) {
  return Date.parse(`${addDaysIso(day, 1)}T03:30:00+03:00`);
}

function log(msg: string) {
  console.log(`${new Date().toISOString()} ${msg}`);
}

/** Günün işleri: önce 19 şehrin near'ı, sonra o günün full şehirleri. */
function tasksForDay(day: string): Task[] {
  return [
    ...ANKARA_DESTINATIONS.map((d) => ({ city: d.code, window: "near" as const })),
    ...ankaraFullForDay(day).map((d) => ({ city: d.code, window: "full" as const })),
  ];
}

function destOf(task: Task): ScrappaDestination {
  const dest = findAnkaraDestination(task.city);
  if (!dest) throw new Error(`Ankara şehri yok: ${task.city}`);
  return dest;
}

function windowDates(day: string, window: ScrappaWindow) {
  return horizonDates(window, new Date(`${day}T09:00:00Z`));
}

function taskItems(day: string, task: Task): Item[] {
  const dest = destOf(task);
  const legs = legsForDest(dest);
  const items: Item[] = [];
  for (const date of windowDates(day, task.window)) {
    for (const leg of legs) items.push({ from: leg.origin, to: leg.destination, date });
  }
  return items;
}

function obsFilter(day: string, window: ScrappaWindow, startedAt: string): MatchObsFilter {
  const dates = windowDates(day, window);
  return {
    observedAtGte: startedAt,
    outboundDateGte: dates[0],
    outboundDateLte: dates[dates.length - 1],
  };
}

function freshState(day: string): State {
  const now = new Date().toISOString();
  return {
    day,
    tasks: tasksForDay(day),
    taskIndex: 0,
    step: "scan",
    itemIndex: 0,
    cityStartedAt: now,
    verifyAttempts: 0,
    pending: [],
    startedAt: now,
    done: false,
    requests: 0,
    upstreamErrors: 0,
    results: [],
  };
}

function loadState(): State | null {
  if (!existsSync(STATE_FILE)) return null;
  try {
    return JSON.parse(readFileSync(STATE_FILE, "utf8")) as State;
  } catch {
    return null;
  }
}

function saveState(s: State) {
  const tmp = `${STATE_FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(s, null, 2));
  renameSync(tmp, STATE_FILE);
}

type Board = Awaited<ReturnType<typeof readScanBoard>>["deals"];

function laneBWorkRunning(board: Board) {
  const job = board?.scrappaJobB;
  if (job?.status === "running") return "B full sürüyor";
  if ((job?.queue ?? []).length > 0) return "B kuyruğunda full var";
  const rm = board?.scrappaRematchJobB;
  if (rm?.status === "running") return "B rematch sürüyor";
  if (hasRematchBookingBacklog(rm)) return "B rematch booking kuyruğu dolu";
  if (hasDueDeferredRt(rm)) return "B'nin ertelenen adayı denenecek";
  return null;
}

function laneBDoneToday(board: Board, today: string): string | null {
  const job = board?.scrappaJobB;
  if (!job?.startedAt) return "B kaydı yok";
  if (turkeyTodayIso(new Date(job.startedAt)) !== today) return "B bugünkü full'ü başlamadı";
  return laneBWorkRunning(board);
}

function taskResult(s: State, task: Task): TaskResult {
  let r = s.results.find((x) => x.city === task.city && x.window === task.window);
  if (!r) {
    r = {
      city: task.city,
      window: task.window,
      scanned: 0,
      fares: 0,
      candidatesTried: 0,
      hero: null,
      booked: null,
      published: false,
    };
    s.results.push(r);
  }
  return r;
}

class Lane {
  private streak = 0;
  private lastYieldCheck = Date.now();

  constructor(
    private admin: SupabaseClient,
    private s: State,
  ) {}

  stopNow() {
    return Date.now() >= stopAtMs(this.s.day);
  }

  /** false → dur (saat doldu ya da B'nin kendi işi geldi). */
  async housekeeping(): Promise<boolean> {
    if (this.stopNow()) return false;
    const now = Date.now();
    if (now - this.lastYieldCheck >= YIELD_CHECK_MS) {
      this.lastYieldCheck = now;
      const busy = laneBWorkRunning((await readScanBoard(this.admin)).deals);
      if (busy) {
        log(`${busy} — kilidi bırakıyorum, cron devam ettirir`);
        return false;
      }
    }
    return true;
  }

  async outage(err: ScrappaUnavailableError): Promise<boolean> {
    this.s.upstreamErrors += 1;
    this.streak += 1;
    let wait: number;
    if (this.streak >= SCRAPPA_SESSION_CIRCUIT_AFTER) {
      wait = SCRAPPA_SESSION_CIRCUIT_PAUSE_MS;
      this.streak = 0;
    } else {
      wait = err.kind === "session" ? SCRAPPA_SESSION_SOFT_PAUSE_MS : SCRAPPA_TRANSIENT_PAUSE_MS;
    }
    log(`Scrappa ${err.kind}: ${err.message} — ${Math.round(wait / 1000)} sn mola`);
    saveState(this.s);
    const until = Date.now() + wait;
    while (Date.now() < until) {
      if (this.stopNow()) return false;
      await sleep(Math.min(30_000, until - Date.now()));
    }
    return true;
  }

  async scanTask(task: Task): Promise<boolean> {
    const dest = destOf(task);
    const items = taskItems(this.s.day, task);
    const res = taskResult(this.s, task);
    while (this.s.itemIndex < items.length) {
      if (!(await this.housekeeping())) return false;
      const item = items[this.s.itemIndex]!;
      try {
        this.s.requests += 1;
        const fare = await scrappaOneWay({ origin: item.from, destination: item.to, date: item.date });
        this.streak = 0;
        res.scanned += 1;
        if (fare) {
          res.fares += 1;
          const row: ObservationRow = {
            route_key: `${item.from}>${item.to}`,
            season_key: item.date.slice(0, 7),
            destination_code: dest.code,
            destination_name: `${item.from}→${item.to}`,
            price: fare.price,
            currency: "USD",
            outbound_date: item.date,
            return_date: null,
            source: "scrappa_oneway",
            discount_percent: null,
            average_price: null,
            airline: fare.airline ?? null,
            stops: typeof fare.stops === "number" ? fare.stops : null,
            self_transfer: fare.selfTransfer === true ? true : null,
          };
          const ins = await insertObservations(this.admin, [row]);
          if (!ins.ok) log(`gözlem yazılamadı: ${ins.error}`);
        }
      } catch (err) {
        if (err instanceof ScrappaUnavailableError) {
          this.s.requests -= 1;
          if (!(await this.outage(err))) return false;
          continue;
        }
        log(`hata ${item.from}>${item.to} ${item.date}: ${err instanceof Error ? err.message : err}`);
      }
      this.s.itemIndex += 1;
      if (this.s.itemIndex % 50 === 0) log(`ESB ${task.city} ${task.window} ${this.s.itemIndex}/${items.length}`);
      saveState(this.s);
      await sleep(SCRAPPA_REQUEST_GAP_MS);
    }
    return true;
  }

  async verifyTask(task: Task): Promise<boolean> {
    const dest = destOf(task);
    const res = taskResult(this.s, task);
    for (;;) {
      if (!(await this.housekeeping())) return false;
      try {
        const out = await matchDestFromDb(this.admin, dest, {
          rematchMode: true,
          obs: obsFilter(this.s.day, task.window, this.s.cityStartedAt),
          startAttempt: this.s.verifyAttempts,
          seedPending: this.s.pending,
          onSessionOk: () => {
            this.streak = 0;
          },
          onAttemptDone: ({ attempts, pending, deferred }) => {
            this.s.verifyAttempts = attempts;
            this.s.pending = pending;
            if (deferred) {
              (this.s.deferred ??= []).push({
                city: dest.code,
                window: task.window,
                outboundDate: deferred.outboundDate,
                returnDate: deferred.returnDate,
                deferUntil: deferred.deferUntil,
                cityStartedAt: this.s.cityStartedAt,
              });
            }
            saveState(this.s);
          },
        });
        this.s.pending = out.pending;
        res.candidatesTried = this.s.verifyAttempts;
        res.hero = out.pending[0]?.deal.price ?? null;
        log(`ESB ${task.city} ${task.window} doğrulama: ${out.pending.length ? `hero $${res.hero}` : "fırsat yok"}`);
        return true;
      } catch (err) {
        if (!(err instanceof ScrappaUnavailableError)) throw err;
        if (!(await this.outage(err))) return false;
      }
    }
  }

  async bookTask(task: Task, pending: RtPending[] = this.s.pending): Promise<Deal | null> {
    const res = taskResult(this.s, task);
    const card = cardFromPending(pending);
    if (!card) return null;
    const hero = [...pending].sort((a, b) => a.deal.price - b.deal.price)[0]!;
    for (let attempt = 1; attempt <= SCRAPPA_BOOKING_MAX_ATTEMPTS; attempt++) {
      try {
        const booked = await applyBookingToDeal(hero, {
          onSessionOk: () => {
            this.streak = 0;
          },
        });
        if (!booked) {
          res.note = "booking fiyatı eşik üstü";
          return null;
        }
        res.booked = booked.price;
        return { ...card, ...booked, dateOptions: card.dateOptions };
      } catch (err) {
        if (!(err instanceof ScrappaUnavailableError)) throw err;
        this.s.upstreamErrors += 1;
        if (err.kind === "session") {
          if (!(await this.outage(err))) return null;
          attempt -= 1;
          continue;
        }
        if (attempt >= SCRAPPA_BOOKING_MAX_ATTEMPTS) break;
        await sleep(SCRAPPA_REMATCH_502_BACKOFF_MS[attempt - 1] ?? 30_000);
        if (this.stopNow()) return null;
      }
    }
    res.note = "booking alınamadı — RT fiyatıyla";
    return card;
  }

  async publishTask(task: Task, card: Deal) {
    const dest = destOf(task);
    const key = destCardKey(dest);
    const res = taskResult(this.s, task);
    const board = await readScanBoard(this.admin);
    const previous = board.deals?.deals ?? [];
    const others = previous.filter((d) => destCodeFromDeal(d) !== key);
    const cityPrev = previous.filter((d) => destCodeFromDeal(d) === key);
    const merged = cityCardWithFresh(cityPrev, card);
    const deals = [
      ...others.filter((d) => !isUnverifiedOneWaySum(d)),
      ...foldOneCardPerCity(merged ? [merged] : []),
    ];
    const { payload, live, previousLive } = foldShowcase(board.deals, deals);
    const saved = await patchScanBoard(this.admin, { deals: payload });
    if (!saved.ok) {
      log(`ESB ${task.city} vitrin yazılamadı: ${saved.error}`);
      return;
    }
    res.published = live.some((d) => destCodeFromDeal(d) === key);
    log(`ESB ${task.city} vitrin: ${res.published ? `kart $${card.price}` : "eşik kapısından geçmedi"}`);
    await notifyNewDeals(this.admin, previousLive, live);
  }

  async retryDeferred(): Promise<boolean> {
    for (;;) {
      const item = (this.s.deferred ?? []).find((d) => Date.parse(d.deferUntil) <= Date.now());
      if (!item) return true;
      if (!(await this.housekeeping())) return false;
      this.s.deferred = (this.s.deferred ?? []).filter((d) => d !== item);
      saveState(this.s);
      const task: Task = { city: item.city, window: item.window };
      const dest = findAnkaraDestination(item.city);
      if (!dest) continue;
      log(`ESB ${item.city} ertelenen aday tekrar: ${item.outboundDate}→${item.returnDate}`);
      try {
        const out = await matchDestFromDb(this.admin, dest, {
          rematchMode: true,
          obs: obsFilter(this.s.day, item.window, item.cityStartedAt),
          onlyPairs: [`${item.outboundDate}|${item.returnDate}`],
          onSessionOk: () => {
            this.streak = 0;
          },
        });
        if (out.pending.length === 0) continue;
        await sleep(BREATHER_MS);
        const card = await this.bookTask(task, out.pending);
        if (card) await this.publishTask(task, card);
      } catch (err) {
        if (!(err instanceof ScrappaUnavailableError)) throw err;
        this.s.deferred = [...(this.s.deferred ?? []), item];
        if (!(await this.outage(err))) return false;
      }
    }
  }

  nextTask() {
    this.s.taskIndex += 1;
    this.s.step = "scan";
    this.s.itemIndex = 0;
    this.s.cityStartedAt = new Date().toISOString();
    this.s.verifyAttempts = 0;
    this.s.pending = [];
    saveState(this.s);
  }

  async run(): Promise<boolean> {
    const tasks = this.s.tasks;
    while (this.s.taskIndex < tasks.length) {
      if (this.s.step === "scan" && !(await this.retryDeferred())) return false;
      const task = tasks[this.s.taskIndex]!;
      if (this.s.step === "scan") {
        if (this.s.itemIndex === 0) {
          this.s.cityStartedAt = new Date().toISOString();
          saveState(this.s);
          log(`ESB ${task.city} ${task.window} tarama başladı`);
        }
        if (!(await this.scanTask(task))) return false;
        this.s.step = "verify";
        saveState(this.s);
        await sleep(BREATHER_MS);
      }
      if (this.s.step === "verify") {
        if (!(await this.verifyTask(task))) return false;
        this.s.step = this.s.pending.length > 0 ? "booking" : "publish";
        saveState(this.s);
        if (this.s.pending.length === 0) {
          this.nextTask();
          continue;
        }
        await sleep(BREATHER_MS);
      }
      if (this.s.step === "booking" || this.s.step === "publish") {
        if (!(await this.housekeeping())) return false;
        const card = await this.bookTask(task);
        if (this.stopNow()) return false;
        if (card) await this.publishTask(task, card);
        this.nextTask();
      }
    }
    if (!(await this.retryDeferred())) return false;
    if ((this.s.deferred ?? []).length > 0) {
      log("ertelenen aday bekliyor — kilidi bırakıyorum, cron devam ettirir");
      return false;
    }
    return true;
  }
}

async function status() {
  const s = loadState();
  console.log(s ? JSON.stringify({ ...s, pending: s.pending.length }, null, 2) : "Durum dosyası yok.");
}

async function main() {
  loadEnv();
  const argv = process.argv.slice(2);
  if (argv[0] === "status") return status();
  const dry = argv.includes("--dry");
  const dateArg = argv[argv.indexOf("--date") + 1];
  const admin = createAdminClient();
  if (!admin) throw new Error("Supabase admin yok (.env.local)");

  const today = dry && argv.includes("--date") && dateArg ? dateArg : turkeyTodayIso();
  const saved = dry ? null : loadState();
  /** Gece yarısından sonra dünün yarım işi 03:30'a kadar sürer. */
  const overnight =
    saved != null && !saved.done && saved.day < today && Date.now() < stopAtMs(saved.day);
  const workDay = overnight && saved ? saved.day : today;
  const minute = trMinute();
  const ANKARA_START_DAY = ankaraStartDay();

  if (dry) {
    const tasks = tasksForDay(workDay);
    const near = tasks.filter((t) => t.window === "near");
    const full = tasks.filter((t) => t.window === "full");
    const count = (list: Task[]) => list.reduce((n, t) => n + taskItems(workDay, t).length, 0);
    log(`${workDay} (${trWeekday(workDay)}): near ${near.length} şehir · ${count(near)} tek yön`);
    log(`full: ${full.map((t) => t.city).join(", ") || "—"} · ${count(full)} tek yön`);
    log(`toplam ${count(tasks)} tek yön (+ doğrulama)`);
    log(
      ANKARA_START_DAY
        ? `ilk gün: ${ANKARA_START_DAY}${workDay < ANKARA_START_DAY ? " — bu gün başlamaz" : ""}`
        : "ANKARA_START_DAY yok — hat kapalı",
    );
    const board = (await readScanBoard(admin)).deals;
    log(`başlama koşulu: ${laneBDoneToday(board, turkeyTodayIso()) ?? "uygun"}`);
    log(`B işçisi: ${otherLiveWorkerPid("b") ?? "yok"}`);
    return;
  }

  if (!ANKARA_START_DAY || workDay < ANKARA_START_DAY) return;
  if (SCRAPPA_HALTED) return log("Scrappa durdurulmuş — çıkış");
  if (!overnight && minute < 4 * 60 + 20) return;

  let state = saved;
  if (state?.day === workDay && state.done) return;

  const board = (await readScanBoard(admin)).deals;
  const wait = overnight ? laneBWorkRunning(board) : laneBDoneToday(board, today);
  if (wait) return log(`bekliyor: ${wait}`);
  const other = otherLiveWorkerPid("b");
  if (other != null) return log(`B kilidi dolu (pid ${other}) — çıkış`);

  const bound = bindLaneApiKey("b");
  if (!bound.ok) throw new Error(bound.error);
  const lock = acquireWorkerLock("b");
  if (!lock.ok) return log(`B kilidi dolu (pid ${lock.pid}) — çıkış`);
  if (!(await acquireWorkerLease("b"))) {
    return log("B hattını başka bilgisayar / klasör tarıyor — çıkış");
  }

  if (state?.day !== workDay) {
    state = freshState(workDay);
    log(`BAŞLADI ${workDay} Ankara · ${state.tasks.length} iş`);
  } else {
    log(`DEVAM ${workDay} Ankara iş ${state.taskIndex}/${state.tasks.length} ${state.step} ${state.itemIndex}`);
  }
  saveState(state);

  const lane = new Lane(admin, state);
  const finished = await lane.run();
  if (finished) {
    state.done = true;
    log("Ankara hattı bitti");
  } else if (lane.stopNow()) {
    state.done = true;
    state.stopReason = "03:30 sert durma";
    log("03:30 — durdu, kalan iş taşınmaz");
  }
  if (state.done) state.finishedAt = new Date().toISOString();
  saveState(state);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
