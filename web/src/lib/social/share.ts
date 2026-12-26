/**
 * 20:00 paylaşımı (VPS): onaylanan taslak için X önizleme kartı + "X'te paylaş" maili.
 * X otomatik paylaşımı ücretli olduğu için gönderi X'in hazır-metin ekranıyla açılır, kullanıcı "Gönder"e basar.
 * X hazır-metin ekranına görsel eklenemiyor: gönderideki dipbilet.com/g/<kod> linkinin önizlemesine
 * bizim görselin yatay kopyası konur (dikeyde alttaki fiyat yazısı kırpılırdı).
 */
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendEmail } from "@/lib/email";
import { loadPhoto, renderPostImage, SHARE_SIZE } from "@/lib/social/render";
import { publishShare, signedImageUrls, type SocialDraft } from "@/lib/social/store";

const SITE_HOST = "dipbilet.com";

function newShareId() {
  const abc = "abcdefghijkmnpqrstuvwxyz23456789";
  return [...randomBytes(7)].map((b) => abc[b % abc.length]).join("");
}

/** Instagram metnindeki site linkini X önizleme linkiyle değiştirir. */
export function xCaption(draft: SocialDraft, shareUrl: string) {
  const lines = draft.caption.split("\n");
  const i = lines.findIndex((l) => /^(https?:\/\/)?dipbilet\.com(\/\S*)?$/.test(l.trim()));
  if (i >= 0) lines[i] = shareUrl;
  else lines.push("", shareUrl);
  return lines.join("\n");
}

export function xIntentUrl(text: string) {
  return `https://x.com/intent/post?text=${encodeURIComponent(text)}`;
}

export async function prepareXShare(admin: SupabaseClient, draft: SocialDraft) {
  const shareId = draft.shareId ?? newShareId();
  const idx = Math.max(0, (draft.chosen ?? 1) - 1);
  const photo = draft.art?.photos[idx] ?? draft.art?.photos[0];
  if (!photo || !draft.art) throw new Error("taslakta görsel bilgisi yok");
  const jpg = await renderPostImage(
    { photo: await loadPhoto(photo), title: draft.art.title, lines: draft.art.lines, big: draft.art.big },
    SHARE_SIZE,
  );
  const target = draft.deal ? `/f/${draft.deal.destCode.toLowerCase()}` : "/";
  const title = draft.deal
    ? `İstanbul → ${draft.deal.city} $${draft.deal.priceUsd} gidiş-dönüş — Dip Bilet`
    : `${draft.promo?.headline ?? "Dip Bilet"} — Dip Bilet`;
  await publishShare(admin, shareId, jpg, {
    draftId: draft.id,
    target,
    title,
    description: "Dip fiyatlı uçak biletleri. Tarihler ve bilet linki üyelere açık — üyelik tamamen ücretsiz.",
  });
  const shareUrl = `${SITE_HOST}/g/${shareId}`;
  return { shareId, shareUrl, text: xCaption(draft, shareUrl) };
}

function escHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export async function mailXShare(
  admin: SupabaseClient,
  draft: SocialDraft,
  share: { text: string },
  instagram: "posted" | "not-connected" | "failed",
  to?: string,
) {
  const recipient = (to ?? process.env.SOCIAL_DRAFT_EMAIL ?? "").trim();
  if (!recipient) return { ok: false, error: "SOCIAL_DRAFT_EMAIL yok" };
  const label = draft.deal ? draft.deal.city : (draft.promo?.theme ?? "tanıtım");
  const igLine =
    instagram === "posted"
      ? "Instagram'da paylaşıldı ✓"
      : instagram === "failed"
        ? "Instagram'a gönderilemedi — görseli indirip elle paylaşman gerekiyor."
        : "Instagram henüz bağlı değil — görseli indirip elle paylaşabilirsin.";
  const subject =
    instagram === "posted" ? `Instagram'da paylaşıldı — X'te de paylaş: ${label}` : `Paylaşım zamanı: ${label}`;
  const intent = xIntentUrl(share.text);
  const chosen = draft.chosen ?? 1;
  const [img] = await signedImageUrls(admin, { ...draft, images: draft.images.slice(chosen - 1, chosen) }, 3 * 86_400);
  const html = `<div style="font-family:Arial,sans-serif;color:#00153d;max-width:560px;line-height:1.5">
  <p style="font-size:17px;margin:0 0 12px"><strong>${escHtml(igLine)}</strong>${draft.instagramPermalink ? ` <a href="${escHtml(draft.instagramPermalink)}" style="font-size:14px">Gönderiyi gör</a>` : ""}</p>
  <a href="${escHtml(intent)}" style="display:block;background:#000;color:#fff;text-decoration:none;text-align:center;padding:16px;border-radius:10px;font-weight:bold;font-size:17px">X'te paylaşmak için tıkla</a>
  <p style="color:#555;font-size:13px;margin:8px 0 16px">X açılınca metin hazır olacak; altında fiyatlı görsel kart olarak görünür. Sadece "Gönder"e bas.</p>
  ${img ? `<a href="${escHtml(img)}"><img src="${escHtml(img)}" width="260" style="width:260px;border-radius:10px;display:block" alt="Görsel"/></a><p style="font-size:13px;margin:6px 0 0"><a href="${escHtml(img)}">Görseli indir</a></p>` : ""}
</div>`;
  const text = [igLine, "", `X'te paylaşmak için: ${intent}`, "", share.text].join("\n");
  return sendEmail({ to: recipient, subject, html, text });
}
