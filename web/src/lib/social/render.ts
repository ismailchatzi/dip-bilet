/**
 * 1080×1350 gönderi görseli (Instagram + X dikey). Yalnız VPS betiklerinde kullanılır (sharp).
 * Stil: alta yakın, beyaz yarı saydam kalın Montserrat; sağ üstte db rozeti.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import sharp, { type OverlayOptions } from "sharp";

/** Instagram / X dikey gönderi. */
export const POST_SIZE = { w: 1080, h: 1350, k: 1 };
/** X link önizlemesi (yatay kart) — dikey görselin alt yazısı kırpılmasın diye ayrı üretilir. */
export const SHARE_SIZE = { w: 1200, h: 630, k: 0.62 };
const FONT = resolve(process.cwd(), "assets/fonts/Montserrat-ExtraBold.ttf");
const BADGE = resolve(process.cwd(), "public/logo-db-badge.png");

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function textImg(text: string, size: number, width: number, alpha: string) {
  const markup = `<span foreground="#FFFFFF" fgalpha="${alpha}">${esc(text)}</span>`;
  return sharp({
    text: { text: markup, font: `Montserrat ExtraBold ${size}`, fontfile: FONT, rgba: true, width, align: "centre", dpi: 72 },
  })
    .png()
    .toBuffer();
}

/** Tek satıra sığana kadar küçült. */
async function fitLine(text: string, size: number, min: number, width: number, alpha: string) {
  let s = size;
  let buf = await textImg(text, s, width, alpha);
  while (s > min) {
    const m = await sharp(buf).metadata();
    if ((m.height ?? 0) <= s * 1.45) break;
    s -= 6;
    buf = await textImg(text, s, width, alpha);
  }
  return buf;
}

async function badge(side = 110) {
  // Logo dosyasının köşeleri beyaz: 2 px kırp, yuvarlak köşe maskesiyle şeffaf yap.
  const mask = Buffer.from(
    `<svg width="188" height="188"><rect width="188" height="188" rx="34" ry="34" fill="#fff"/></svg>`,
  );
  const rounded = await sharp(readFileSync(BADGE))
    .extract({ left: 2, top: 2, width: 188, height: 188 })
    .ensureAlpha()
    .composite([{ input: mask, blend: "dest-in" }])
    .png()
    .toBuffer();
  return sharp(rounded).resize(side, side).png().toBuffer();
}

export async function loadPhoto(src: string): Promise<Buffer> {
  if (/^https?:\/\//.test(src)) {
    const res = await fetch(src, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`fotoğraf indirilemedi ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
  return readFileSync(resolve(process.cwd(), "public", src.replace(/^\//, "")));
}

/** Uzun başlık (18+ harf, 3+ kelime) iki dengeli satıra; kısa başlık tek satır. */
export function balancedLines(text: string): string[] {
  const words = text.trim().split(/\s+/);
  if (text.length < 18 || words.length < 3) return [text];
  let best: string[] = [text];
  let bestScore = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" ");
    const b = words.slice(i).join(" ");
    const score = Math.max(a.length, b.length);
    if (score < bestScore) {
      bestScore = score;
      best = [a, b];
    }
  }
  return best;
}

export type PostImageInput = {
  photo: Buffer;
  /** Büyük başlık: "İSTANBUL-PRAG" ya da tanıtım başlığı. */
  title: string;
  /** Orta satırlar: "GİDİŞ DÖNÜŞ", "AKTARMASIZ" … */
  lines: string[];
  /** En büyük satır: "$117" ya da "DİPBİLET.COM". */
  big: string;
};

export async function renderPostImage(
  input: PostImageInput,
  size: { w: number; h: number; k: number } = POST_SIZE,
): Promise<Buffer> {
  const W = size.w;
  const H = size.h;
  const k = size.k;
  const px = (n: number) => Math.round(n * k);
  const base = await sharp(input.photo).resize(W, H, { fit: "cover", position: "attention" }).toBuffer();
  if (!input.title && input.lines.length === 0 && !input.big) {
    // Yazısız görsel (tanıtım): yalnız fotoğraf + rozet.
    return sharp(base)
      .composite([{ input: await badge(px(110)), left: W - px(110) - px(48), top: px(48) }])
      .jpeg({ quality: 88 })
      .toBuffer();
  }
  const shade = Buffer.from(
    `<svg width="${W}" height="${H}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0.42" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.62"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/></svg>`,
  );
  const titleText = input.title.toLocaleUpperCase("tr-TR");
  const titleBufs = await Promise.all(
    balancedLines(titleText).map((l) => fitLine(l, px(104), px(56), W - 120, "88%")),
  );
  const lines = await Promise.all(
    input.lines.map((l) => fitLine(l.toLocaleUpperCase("tr-TR"), px(58), px(36), W - 140, "82%")),
  );
  const big = await fitLine(input.big.toLocaleUpperCase("tr-TR"), px(132), px(70), W - 140, "92%");
  const parts = [...titleBufs, ...lines, big];
  const metas = await Promise.all(parts.map((b) => sharp(b).metadata()));
  const gap = px(14);
  const total = metas.reduce((s, m) => s + (m.height ?? 0), 0) + gap * (parts.length - 1);
  let y = H - px(90) - total;
  const comps: OverlayOptions[] = [{ input: shade }];
  parts.forEach((b, i) => {
    comps.push({ input: b, left: Math.round((W - (metas[i]!.width ?? 0)) / 2), top: Math.round(y) });
    y += (metas[i]!.height ?? 0) + gap;
  });
  comps.push({ input: await badge(px(110)), left: W - px(110) - px(48), top: px(48) });
  return sharp(base).composite(comps).jpeg({ quality: 88 }).toBuffer();
}
