/**
 * Sosyal medya ajanı — sabah taslak hazırlar, onay mailini atar.
 * Çarşamba / Cuma / Pazar: fırsat gönderisi. Diğer günler: gerekiyorsa tanıtım gönderisi.
 * Cron (VPS, TR saati): 09:30 ve yedek olarak 11:30; taslak varsa tekrar üretmez.
 *
 * npx tsx scripts/social-agent.ts                 → normal çalışma
 * npx tsx scripts/social-agent.ts --deal          → bugün fırsat taslağı (gün kuralı yok)
 * npx tsx scripts/social-agent.ts --promo         → bugün tanıtım taslağı (gün / aralık kuralı yok)
 * npx tsx scripts/social-agent.ts --no-mail       → mail atma
 * npx tsx scripts/social-agent.ts --to x@y.com    → maili bu adrese at
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildDealDraft, buildPromoDraft } from "@/lib/social/agent";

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

async function main() {
  loadEnv();
  const args = process.argv.slice(2);
  const toIdx = args.indexOf("--to");
  const mailTo = toIdx >= 0 ? args[toIdx + 1] : undefined;
  const noMail = args.includes("--no-mail");
  const forceDeal = args.includes("--deal");
  const forcePromo = args.includes("--promo");
  const admin = createAdminClient();
  if (!admin) throw new Error("Supabase admin yok");
  const stamp = new Date().toISOString();
  const log = (m: string) => console.log(`${stamp} sosyal: ${m}`);

  if (!forcePromo) {
    const r = await buildDealDraft(admin, { log, force: forceDeal, noMail, mailTo });
    log(`fırsat: ${r.status}${r.draft ? ` (${r.draft.id})` : ""}`);
  }
  if (!forceDeal) {
    const r = await buildPromoDraft(admin, { log, force: forcePromo, noMail, mailTo });
    log(`tanıtım: ${r.status}${r.draft ? ` (${r.draft.id})` : ""}`);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(`sosyal ajan hata: ${(err as Error).message}`);
  process.exit(1);
});
