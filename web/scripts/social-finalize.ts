/**
 * 20:00 TR — günün sosyal taslaklarını kapatır.
 * Onaylanmamış taslak: görselleri silinir, "expired" olur.
 * Onaylanan: hesaplar bağlanınca burada paylaşılacak (henüz bağlı değil → onaylı kalır,
 * onay sayfasından indirilip elle paylaşılabilir).
 *
 * npx tsx scripts/social-finalize.ts
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createAdminClient } from "@/lib/supabase/admin";
import { deleteDraftImages, listDraftIds, loadDraft, saveDraft, turkeyToday } from "@/lib/social/store";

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
  const admin = createAdminClient();
  if (!admin) throw new Error("Supabase admin yok");
  const today = turkeyToday();
  const stamp = new Date().toISOString();
  for (const id of await listDraftIds(admin)) {
    const draft = await loadDraft(admin, id);
    if (!draft || draft.status !== "pending") continue;
    // Bugünün taslağı 20:00'den önce kapanmaz; geçmiş günlerin bekleyenleri her zaman kapanır.
    if (draft.postDate === today.iso && today.hour < 20) continue;
    if (draft.postDate > today.iso) continue;
    await deleteDraftImages(admin, draft);
    await saveDraft(admin, { ...draft, status: "expired", images: [] });
    console.log(`${stamp} sosyal: ${id} onaylanmadı — silindi`);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(`sosyal finalize hata: ${(err as Error).message}`);
  process.exit(1);
});
