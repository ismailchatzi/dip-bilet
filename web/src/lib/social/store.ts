/**
 * Sosyal medya taslakları — Supabase Storage'da gizli "social-drafts" klasörü.
 * Tablo yok: her taslak drafts/<id>/draft.json + 1.jpg, 2.jpg, 3.jpg.
 * history.json: paylaşılan / onaylanan son gönderiler (aynı şehri sık tekrarlamamak için).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export const SOCIAL_BUCKET = "social-drafts";
/** Herkese açık: X link önizlemesi görseli + /g/<kısa kod> bilgisi (yalnız paylaşım anında yazılır). */
export const SOCIAL_PUBLIC_BUCKET = "social-public";

export type SocialDraftKind = "deal" | "promo";
export type SocialDraftStatus = "pending" | "approved" | "rejected" | "posted" | "expired";

export type SocialDraft = {
  id: string;
  kind: SocialDraftKind;
  /** Taslağın paylaşılacağı gün (TR, YYYY-MM-DD) — 20:00'de. */
  postDate: string;
  createdAt: string;
  status: SocialDraftStatus;
  /** Onay linkindeki gizli anahtar. */
  token: string;
  /** Mailde "neden şimdi" açıklaması. */
  reason: string;
  caption: string;
  /** Görsel seçenekleri: drafts/<id>/1.jpg ... */
  images: string[];
  chosen?: number;
  decidedAt?: string;
  postedAt?: string;
  deal?: {
    id: string;
    destCode: string;
    city: string;
    priceUsd: number;
    nonstop: boolean;
    outboundDate?: string;
    returnDate?: string;
    verifiedUsd?: number | null;
  };
  promo?: { theme: string; headline: string };
  /** Görseli yeniden üretmek için (X yatay önizlemesi): fotoğraf kaynakları + yazılar. */
  art?: { photos: string[]; title: string; lines: string[]; big: string };
  /** 20:00 paylaşımı: dipbilet.com/g/<shareId> önizleme linki. */
  shareId?: string;
  /** 20:00 "X'te paylaş" maili atıldı mı. */
  shareMailedAt?: string;
  /** Instagram'a gönderildiyse gönderi kimliği. */
  instagramMediaId?: string;
  instagramPermalink?: string;
  /** Instagram denendi ama gönderilemedi (tekrar denenmez; mailde elle paylaş denir). */
  instagramError?: string;
};

export type SocialShare = {
  draftId: string;
  /** İnsanın gideceği sayfa: /f/prg ya da / */
  target: string;
  title: string;
  description: string;
  image: string;
};

export type SocialHistoryItem = {
  id: string;
  kind: SocialDraftKind;
  postDate: string;
  destCode?: string;
  theme?: string;
};

const enc = (v: unknown) => new Blob([JSON.stringify(v, null, 2)], { type: "application/json" });

/**
 * Storage indirmeleri CDN önbelleğinden eski kopya dönebiliyor (onay durumu geç görünürdü).
 * Her okumada yeni imzalı link (benzersiz URL) + no-store → her zaman güncel dosya.
 */
async function readJson(admin: SupabaseClient, path: string): Promise<unknown | null> {
  const { data, error } = await admin.storage.from(SOCIAL_BUCKET).createSignedUrl(path, 60);
  if (error || !data?.signedUrl) return null;
  const res = await fetch(`${data.signedUrl}&nc=${Date.now()}${Math.random().toString(36).slice(2, 8)}`, {
    cache: "no-store",
  });
  if (!res.ok) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

async function writeJson(admin: SupabaseClient, path: string, value: unknown) {
  const { error } = await admin.storage
    .from(SOCIAL_BUCKET)
    .upload(path, enc(value), { upsert: true, contentType: "application/json", cacheControl: "0" });
  return error;
}

export async function ensureSocialBucket(admin: SupabaseClient) {
  const { data } = await admin.storage.getBucket(SOCIAL_BUCKET);
  if (data) return;
  const { error } = await admin.storage.createBucket(SOCIAL_BUCKET, { public: false });
  if (error && !/already exists/i.test(error.message)) throw new Error(`bucket: ${error.message}`);
}

export async function ensurePublicBucket(admin: SupabaseClient) {
  const { data } = await admin.storage.getBucket(SOCIAL_PUBLIC_BUCKET);
  if (data) return;
  const { error } = await admin.storage.createBucket(SOCIAL_PUBLIC_BUCKET, { public: true });
  if (error && !/already exists/i.test(error.message)) throw new Error(`bucket: ${error.message}`);
}

/** X önizlemesi: yatay görsel + bilgi dosyası, herkese açık. Görselin herkese açık URL'ini döner. */
export async function publishShare(
  admin: SupabaseClient,
  shareId: string,
  jpg: Buffer,
  info: Omit<SocialShare, "image">,
) {
  await ensurePublicBucket(admin);
  const bucket = admin.storage.from(SOCIAL_PUBLIC_BUCKET);
  const up = await bucket.upload(`${shareId}.jpg`, jpg, { upsert: true, contentType: "image/jpeg" });
  if (up.error) throw new Error(`önizleme görseli yazılamadı: ${up.error.message}`);
  const image = bucket.getPublicUrl(`${shareId}.jpg`).data.publicUrl;
  const meta: SocialShare = { ...info, image };
  const upJson = await bucket.upload(`${shareId}.json`, enc(meta), {
    upsert: true,
    contentType: "application/json",
  });
  if (upJson.error) throw new Error(`önizleme bilgisi yazılamadı: ${upJson.error.message}`);
  return meta;
}

export async function readShare(admin: SupabaseClient, shareId: string): Promise<SocialShare | null> {
  if (!/^[a-z0-9]{4,16}$/.test(shareId)) return null;
  const { data, error } = await admin.storage.from(SOCIAL_PUBLIC_BUCKET).download(`${shareId}.json`);
  if (error || !data) return null;
  try {
    return JSON.parse(await data.text()) as SocialShare;
  } catch {
    return null;
  }
}

export function draftPath(id: string, file: string) {
  return `drafts/${id}/${file}`;
}

export async function saveDraft(admin: SupabaseClient, draft: SocialDraft) {
  const error = await writeJson(admin, draftPath(draft.id, "draft.json"), draft);
  if (error) throw new Error(`taslak yazılamadı: ${error.message}`);
}

export async function uploadDraftImage(admin: SupabaseClient, id: string, n: number, jpg: Buffer) {
  const path = draftPath(id, `${n}.jpg`);
  const { error } = await admin.storage
    .from(SOCIAL_BUCKET)
    .upload(path, jpg, { upsert: true, contentType: "image/jpeg", cacheControl: "0" });
  if (error) throw new Error(`görsel yazılamadı: ${error.message}`);
  return path;
}

export async function loadDraft(admin: SupabaseClient, id: string): Promise<SocialDraft | null> {
  if (!/^[0-9a-z-]{6,64}$/.test(id)) return null;
  const draft = (await readJson(admin, draftPath(id, "draft.json"))) as SocialDraft | null;
  return draft && typeof draft === "object" && draft.id === id ? draft : null;
}

export async function listDraftIds(admin: SupabaseClient): Promise<string[]> {
  const { data, error } = await admin.storage.from(SOCIAL_BUCKET).list("drafts", { limit: 1000 });
  if (error || !data) return [];
  return data.map((f) => f.name).filter((n) => /^[0-9a-z-]+$/.test(n));
}

/** Görselleri siler; draft.json karar kaydı olarak kalır. */
export async function deleteDraftImages(admin: SupabaseClient, draft: SocialDraft) {
  if (draft.images.length === 0) return;
  await admin.storage.from(SOCIAL_BUCKET).remove(draft.images);
}

export async function signedImageUrls(admin: SupabaseClient, draft: SocialDraft, seconds = 2 * 86_400) {
  if (draft.images.length === 0) return [];
  const { data, error } = await admin.storage.from(SOCIAL_BUCKET).createSignedUrls(draft.images, seconds);
  if (error || !data) return [];
  return data.map((d) => d.signedUrl ?? "");
}

export async function readHistory(admin: SupabaseClient): Promise<SocialHistoryItem[]> {
  const list = await readJson(admin, "history.json");
  return Array.isArray(list) ? (list as SocialHistoryItem[]) : [];
}

export async function appendHistory(admin: SupabaseClient, item: SocialHistoryItem) {
  const list = (await readHistory(admin)).filter((h) => h.id !== item.id);
  list.push(item);
  const error = await writeJson(admin, "history.json", list.slice(-200));
  if (error) throw new Error(`geçmiş yazılamadı: ${error.message}`);
}

/** TR takvim günü (YYYY-MM-DD) ve haftanın günü (0=Pazar). */
export function turkeyToday(now = new Date()) {
  const tr = new Date(now.getTime() + 3 * 3_600_000);
  return { iso: tr.toISOString().slice(0, 10), weekday: tr.getUTCDay(), hour: tr.getUTCHours() };
}
