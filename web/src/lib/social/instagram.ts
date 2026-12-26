/**
 * Instagram otomatik paylaşımı (VPS, 20:00): Meta Graph API — önce görsel+metinle "konteyner" açılır,
 * Instagram görseli indirip hazırlayınca yayınlanır.
 * Anahtar yalnız VPS .env.local'da: IG_ACCESS_TOKEN (süresiz sistem kullanıcısı anahtarı), IG_USER_ID.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { signedImageUrls, type SocialDraft } from "@/lib/social/store";

const GRAPH = "https://graph.facebook.com/v21.0";

export function instagramConfigured() {
  return Boolean(process.env.IG_ACCESS_TOKEN?.trim() && process.env.IG_USER_ID?.trim());
}

async function graph(path: string, params: Record<string, string>, method: "GET" | "POST") {
  const token = process.env.IG_ACCESS_TOKEN!.trim();
  const body = new URLSearchParams({ ...params, access_token: token });
  const url = method === "GET" ? `${GRAPH}/${path}?${body}` : `${GRAPH}/${path}`;
  const res = await fetch(url, {
    method,
    body: method === "POST" ? body : undefined,
    signal: AbortSignal.timeout(60_000),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown> & {
    error?: { message?: string; code?: number };
  };
  if (!res.ok || json.error) {
    // Hata metninde anahtar geçmesin.
    const msg = String(json.error?.message ?? `HTTP ${res.status}`).split(token).join("***");
    throw new Error(`instagram: ${msg}`);
  }
  return json;
}

/** Instagram'ın 2.200 karakter / 30 etiket sınırı. */
function igCaption(caption: string) {
  let tags = 0;
  const out = caption.replace(/#[\p{L}\p{N}_]+/gu, (t) => (++tags <= 30 ? t : "")).replace(/[ \t]+$/gm, "");
  return out.length <= 2200 ? out : out.slice(0, 2200);
}

/** Seçilen görseli metniyle Instagram'a atar; gönderi kimliği ve linkini döner. */
export async function postToInstagram(admin: SupabaseClient, draft: SocialDraft) {
  if (!instagramConfigured()) throw new Error("instagram: anahtar yok");
  const userId = process.env.IG_USER_ID!.trim();
  const chosen = draft.chosen ?? 1;
  const [imageUrl] = await signedImageUrls(admin, { ...draft, images: draft.images.slice(chosen - 1, chosen) }, 3600);
  if (!imageUrl) throw new Error("instagram: görsel linki alınamadı");

  const container = await graph(`${userId}/media`, { image_url: imageUrl, caption: igCaption(draft.caption) }, "POST");
  const creationId = String(container.id ?? "");
  if (!creationId) throw new Error("instagram: konteyner açılamadı");

  // Instagram görseli indirip işleyene kadar bekle (genelde birkaç saniye).
  for (let i = 0; i < 20; i++) {
    const st = await graph(creationId, { fields: "status_code" }, "GET");
    if (st.status_code === "FINISHED") break;
    if (st.status_code === "ERROR" || st.status_code === "EXPIRED") throw new Error(`instagram: görsel işlenemedi (${st.status_code})`);
    await new Promise((r) => setTimeout(r, 3000));
  }

  const published = await graph(`${userId}/media_publish`, { creation_id: creationId }, "POST");
  const mediaId = String(published.id ?? "");
  if (!mediaId) throw new Error("instagram: yayınlanamadı");
  let permalink: string | undefined;
  try {
    const info = await graph(mediaId, { fields: "permalink" }, "GET");
    permalink = typeof info.permalink === "string" ? info.permalink : undefined;
  } catch {
    // link alınamasa da gönderi yayında
  }
  return { mediaId, permalink };
}
