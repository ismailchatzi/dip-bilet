/**
 * Hat kilidinin veritabanı ayağı. Dosya kilidi (scrappa-worker-lock) yalnız aynı
 * klasördeki süreçleri görür; başka bilgisayar / klasörden açılan işçi aynı işi
 * ikinci kez tarıyordu (2026-12-03, ~2.900 boşa istek).
 *
 * Önce dosya kilidi alınır, sonra lease. Aynı makine + klasör eski lease'i beklemeden
 * devralır (dosya kilidi orada zaten tek süreç garantisi verir).
 * Tablo yoksa (supabase/scrappa_worker_leases.sql çalıştırılmadıysa) veya DB'ye
 * ulaşılamazsa tarama durmaz: eski davranış, yalnız dosya kilidi.
 */
import { createHash, randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ScrappaLane } from "@/lib/scan/scrappa-lane";

const TABLE = "scrappa_worker_leases";
const LEASE_TTL_MS = 3 * 60_000;
const RENEW_EVERY_MS = 30_000;
/** Devralınan uzak işçi en geç bir yenileme turunda kapanır; o kadar bekle. */
const STEAL_WAIT_MS = RENEW_EVERY_MS + 10_000;

type Admin = NonNullable<ReturnType<typeof createAdminClient>>;

export function leaseHost() {
  return createHash("sha256")
    .update(`${hostname()}|${process.cwd()}`)
    .digest("hex")
    .slice(0, 16);
}

const owner = `${process.pid}-${randomUUID()}`;
let timer: ReturnType<typeof setInterval> | null = null;

const expiry = () => new Date(Date.now() + LEASE_TTL_MS).toISOString();

async function renew(admin: Admin, lane: ScrappaLane) {
  const { data, error } = await admin
    .from(TABLE)
    .update({ expires_at: expiry() })
    .eq("lane", lane)
    .eq("owner", owner)
    .select("lane");
  // Ağ hatası kaybetmek değildir; yalnız satır artık bizim değilse çık.
  if (error || !data || data.length > 0) return;
  console.log(`kilit ${lane}: başka işçi devraldı — bu süreç kapanıyor`);
  process.exit(0);
}

function keepAlive(admin: Admin, lane: ScrappaLane) {
  if (timer) clearInterval(timer);
  timer = setInterval(() => {
    renew(admin, lane).catch(() => {
      /* sonraki turda tekrar */
    });
  }, RENEW_EVERY_MS);
  timer.unref();
}

/** Dosya kilidi alındıktan sonra çağrılır. false → hattı başka makine / klasör tutuyor. */
export async function acquireWorkerLease(
  lane: ScrappaLane,
  opts?: { steal?: boolean },
): Promise<boolean> {
  const admin = createAdminClient();
  if (!admin) return true;
  const host = leaseHost();
  const mine = { owner, host, expires_at: expiry() };

  const { data, error } = await admin
    .from(TABLE)
    .update(mine)
    .eq("lane", lane)
    .or(
      `owner.is.null,expires_at.lt."${new Date().toISOString()}",host.eq.${host}`,
    )
    .select("lane");
  if (error) {
    console.warn(`kilit ${lane}: DB kilidi yok (${error.message}) — yalnız dosya kilidi`);
    return true;
  }
  if (data.length > 0) {
    keepAlive(admin, lane);
    return true;
  }
  if (!opts?.steal) return false;

  const stolen = await admin
    .from(TABLE)
    .update(mine)
    .eq("lane", lane)
    .select("lane");
  if (stolen.error || stolen.data.length === 0) {
    console.warn(`kilit ${lane}: DB satırı yok — yalnız dosya kilidi`);
    return true;
  }
  keepAlive(admin, lane);
  console.log(
    `kilit ${lane}: başka makineden devralındı — ${STEAL_WAIT_MS / 1000} sn eski işçinin kapanması bekleniyor`,
  );
  await new Promise((r) => setTimeout(r, STEAL_WAIT_MS));
  return true;
}

/** 03:55 kesimi: başka makinedeki işçi de bir sonraki yenilemede kapansın. */
export async function clearWorkerLease(lane: ScrappaLane) {
  const admin = createAdminClient();
  if (!admin) return;
  const { error } = await admin
    .from(TABLE)
    .update({ owner: null, host: null, expires_at: null })
    .eq("lane", lane);
  if (error) console.warn(`kilit ${lane}: DB kilidi boşaltılamadı (${error.message})`);
}
