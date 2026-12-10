import { clientIp, hashOtpIp, otpPepper } from "@/lib/otp";
import { createAdminClient } from "@/lib/supabase/admin";

const TABLE = "admin_login_attempts";
export const ADMIN_LOGIN_MAX_FAILS = 3;
export const ADMIN_LOGIN_BLOCK_MIN = 15;
const WINDOW_MS = ADMIN_LOGIN_BLOCK_MIN * 60_000;

/** Tablo yoksa / DB'ye ulaşılamazsa yedek sayaç (sunucu örneği başına). */
const memory = new Map<string, number[]>();

function memoryReserve(key: string) {
  const now = Date.now();
  const hits = (memory.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  const allowed = hits.length < ADMIN_LOGIN_MAX_FAILS;
  if (allowed) hits.push(now);
  memory.set(key, hits);
  return allowed;
}

/**
 * Şifreye bakmadan önce bir deneme hakkı ayırır. Önce yazıp sonra sayar: aynı anda
 * gelen istekler sınırı aşamaz. Engelliyken yeni kayıt yazılmaz, süre uzamaz.
 */
export async function reserveAdminLogin(
  request: Request,
): Promise<{ allowed: boolean; clear: () => Promise<void> }> {
  const key = hashOtpIp(clientIp(request) || "unknown", otpPepper() ?? "admin");
  const admin = createAdminClient();
  const fallback = () => ({
    allowed: memoryReserve(key),
    clear: async () => {
      memory.delete(key);
    },
  });
  if (!admin) return fallback();

  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  const count = () =>
    admin
      .from(TABLE)
      .select("id", { count: "exact" })
      .eq("ip_hash", key)
      .gte("created_at", since)
      .limit(1);

  const before = await count();
  if (before.error) return fallback();
  const clear = async () => {
    await admin.from(TABLE).delete().eq("ip_hash", key);
  };
  if ((before.count ?? 0) >= ADMIN_LOGIN_MAX_FAILS) return { allowed: false, clear };

  const ins = await admin.from(TABLE).insert({ ip_hash: key });
  if (ins.error) return fallback();
  const after = await count();
  return {
    allowed: !after.error && (after.count ?? 0) <= ADMIN_LOGIN_MAX_FAILS,
    clear,
  };
}
