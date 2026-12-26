/**
 * 20:00 TR — günün sosyal taslaklarını kapatır.
 * Onaylanmamış taslak: görselleri silinir, "expired" olur.
 * Onaylanan: Instagram'a otomatik paylaşılır + X önizleme kartı hazırlanır ve
 * "X'te paylaşmak için tıkla" maili gider (X otomatik paylaşımı ücretli; kullanıcı tek tıkla paylaşır).
 *
 * npx tsx scripts/social-finalize.ts
 * npx tsx scripts/social-finalize.ts --share <taslak-id> [--to x@y.com]  → saat beklemeden paylaşım mailini dene
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createAdminClient } from "@/lib/supabase/admin";
import { instagramConfigured, postToInstagram } from "@/lib/social/instagram";
import { mailXShare, prepareXShare } from "@/lib/social/share";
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
  const args = process.argv.slice(2);
  const forceId = args.includes("--share") ? args[args.indexOf("--share") + 1] : undefined;
  const mailTo = args.includes("--to") ? args[args.indexOf("--to") + 1] : undefined;
  for (const id of await listDraftIds(admin)) {
    let draft = await loadDraft(admin, id);
    if (!draft) continue;
    if (forceId && id !== forceId) continue;
    if ((draft.status === "approved" || draft.status === "posted") && !draft.shareMailedAt) {
      const due = forceId === id || (draft.postDate <= today.iso && (draft.postDate < today.iso || today.hour >= 20));
      if (!due) continue;
      let instagram: "posted" | "not-connected" | "failed" = "not-connected";
      if (draft.instagramMediaId) instagram = "posted";
      else if (draft.instagramError) instagram = "failed";
      else if (instagramConfigured()) {
        // Önce "deneniyor" kaydı: script yarıda kesilirse ikinci kez paylaşmasın.
        await saveDraft(admin, { ...draft, instagramError: "deneniyor" });
        try {
          const ig = await postToInstagram(admin, draft);
          draft = { ...draft, instagramMediaId: ig.mediaId, instagramPermalink: ig.permalink, instagramError: undefined, status: "posted", postedAt: new Date().toISOString() };
          instagram = "posted";
          console.log(`${stamp} sosyal: ${id} Instagram'da paylaşıldı ${ig.permalink ?? ig.mediaId}`);
        } catch (err) {
          draft = { ...draft, instagramError: (err as Error).message };
          instagram = "failed";
          console.log(`${stamp} sosyal: ${id} Instagram hatası: ${(err as Error).message}`);
        }
        await saveDraft(admin, draft);
      }
      const share = await prepareXShare(admin, draft);
      const res = await mailXShare(admin, draft, share, instagram, mailTo);
      await saveDraft(admin, {
        ...draft,
        shareId: share.shareId,
        shareMailedAt: res.ok ? new Date().toISOString() : undefined,
      });
      console.log(`${stamp} sosyal: ${id} paylaşım maili ${res.ok ? "gönderildi" : `gönderilemedi: ${res.error}`} (${share.shareUrl})`);
      continue;
    }
    if (draft.status !== "pending") continue;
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
