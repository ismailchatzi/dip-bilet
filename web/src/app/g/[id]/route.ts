import { createAdminClient } from "@/lib/supabase/admin";
import { readShare } from "@/lib/social/store";

export const dynamic = "force-dynamic";

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * X gönderisindeki kısa link: X'in önizleme robotu buradaki büyük görseli (fiyatlı) gösterir,
 * insan tıklayınca fırsat sayfasına (/f/<şehir>) ya da ana sayfaya geçer.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const admin = createAdminClient();
  const share = admin ? await readShare(admin, id) : null;
  const target = `https://dipbilet.com${share?.target ?? "/"}`;
  if (!share) return Response.redirect(target, 302);
  const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8">
<title>${esc(share.title)}</title>
<meta name="robots" content="noindex">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Dip Bilet">
<meta property="og:title" content="${esc(share.title)}">
<meta property="og:description" content="${esc(share.description)}">
<meta property="og:image" content="${esc(share.image)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:url" content="${esc(target)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(share.title)}">
<meta name="twitter:description" content="${esc(share.description)}">
<meta name="twitter:image" content="${esc(share.image)}">
<meta http-equiv="refresh" content="0;url=${esc(target)}">
</head><body><script>location.replace(${JSON.stringify(target)})</script>
<a href="${esc(target)}">Dip Bilet</a></body></html>`;
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" },
  });
}
