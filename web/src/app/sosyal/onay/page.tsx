import type { Metadata } from "next";
import { timingSafeEqual } from "node:crypto";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  appendHistory,
  deleteDraftImages,
  loadDraft,
  saveDraft,
  signedImageUrls,
  turkeyToday,
  type SocialDraft,
} from "@/lib/social/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Gönderi onayı — Dip Bilet",
  robots: { index: false, follow: false },
};

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function one(v: string | string[] | undefined) {
  return (Array.isArray(v) ? v[0] : v) ?? "";
}

function tokenOk(draft: SocialDraft, token: string) {
  const a = Buffer.from(draft.token);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Karar yalnız paylaşım günü 20:00'den önce verilebilir. */
function stillOpen(draft: SocialDraft) {
  const now = turkeyToday();
  return (
    draft.status === "pending" && draft.postDate === now.iso && now.hour < 20
  );
}

async function loadChecked(id: string, token: string) {
  const admin = createAdminClient();
  if (!admin) return { admin: null, draft: null };
  const draft = await loadDraft(admin, id);
  if (!draft || !tokenOk(draft, token)) return { admin, draft: null };
  return { admin, draft };
}

async function decide(formData: FormData) {
  "use server";
  const id = String(formData.get("id") ?? "");
  const token = String(formData.get("t") ?? "");
  const action = String(formData.get("action") ?? "");
  const { admin, draft } = await loadChecked(id, token);
  if (!admin || !draft) redirect("/sosyal/onay?hata=1");
  const back = `/sosyal/onay?id=${encodeURIComponent(id)}&t=${encodeURIComponent(token)}`;
  if (!stillOpen(draft)) redirect(back);

  if (action === "approve") {
    const g = Number(formData.get("g"));
    const chosen =
      Number.isInteger(g) && g >= 1 && g <= draft.images.length ? g : 1;
    const next: SocialDraft = {
      ...draft,
      status: "approved",
      chosen,
      decidedAt: new Date().toISOString(),
    };
    await saveDraft(admin, next);
    await appendHistory(admin, {
      id: draft.id,
      kind: draft.kind,
      postDate: draft.postDate,
      destCode: draft.deal?.destCode,
      theme: draft.promo?.theme,
    });
  } else if (action === "reject") {
    await deleteDraftImages(admin, draft);
    await saveDraft(admin, {
      ...draft,
      status: "rejected",
      images: [],
      decidedAt: new Date().toISOString(),
    });
  }
  redirect(back);
}

// Sitenin gövdesi koyu lacivert: sayfa kendi açık zeminini çizer, yoksa lacivert yazı görünmez.
const page: React.CSSProperties = {
  minHeight: "100vh",
  background: "#eef2f8",
  padding: "24px 12px",
};
const box: React.CSSProperties = {
  maxWidth: 560,
  margin: "0 auto",
  padding: "8px 18px 32px",
  background: "#fff",
  borderRadius: 16,
  fontFamily: "Arial, sans-serif",
  color: "#00153d",
  lineHeight: 1.5,
};
const btn: React.CSSProperties = {
  border: 0,
  borderRadius: 10,
  padding: "14px 18px",
  fontSize: 16,
  fontWeight: 700,
  cursor: "pointer",
  width: "100%",
};

export default async function SocialApprovalPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const id = one(sp.id);
  const token = one(sp.t);
  const { admin, draft } =
    id && token ? await loadChecked(id, token) : { admin: null, draft: null };

  if (!admin || !draft) {
    return (
      <main style={page}>
        <div style={box}>
          <h1>Taslak bulunamadı</h1>
          <p>Link geçersiz ya da taslak silinmiş.</p>
        </div>
      </main>
    );
  }

  const urls = await signedImageUrls(admin, draft, 3_600);
  const g = Number(one(sp.g)) || draft.chosen || 1;
  const title =
    draft.kind === "deal"
      ? `Fırsat gönderisi: ${draft.deal?.city}`
      : `Tanıtım gönderisi: ${draft.promo?.theme}`;
  const hidden = (
    <>
      <input type="hidden" name="id" value={draft.id} />
      <input type="hidden" name="t" value={token} />
    </>
  );

  if (draft.status === "approved") {
    const img = urls[(draft.chosen ?? 1) - 1];
    return (
      <main style={page}>
        <div style={box}>
          <h1>Onaylandı ✓</h1>
          <p>
            {title}. Şimdi hiçbir şey paylaşılmadı. Bugün saat 20:00&apos;de
            Instagram&apos;a otomatik gidecek ve sana &quot;X&apos;te paylaşmak
            için tıkla&quot; maili gelecek.
          </p>
          {img ? (
            <a href={img} download={`${draft.id}.jpg`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={img}
                alt="Onaylanan görsel"
                style={{ width: "100%", borderRadius: 12 }}
              />
            </a>
          ) : null}
          <pre
            style={{
              whiteSpace: "pre-wrap",
              background: "#f7f7f7",
              padding: 12,
              borderRadius: 10,
              fontFamily: "inherit",
            }}
          >
            {draft.caption}
          </pre>
        </div>
      </main>
    );
  }

  if (draft.status !== "pending" || !stillOpen(draft)) {
    const label =
      draft.status === "rejected"
        ? "Bu taslak onaylanmadı ve silindi."
        : draft.status === "posted"
          ? "Bu gönderi paylaşıldı."
          : "Bu taslağın süresi doldu (onay bekleme süresi paylaşım günü 20:00'de biter).";
    return (
      <main style={page}>
        <div style={box}>
          <h1>{title}</h1>
          <p>{label}</p>
        </div>
      </main>
    );
  }

  if (one(sp.karar) === "red") {
    return (
      <main style={page}>
        <div style={box}>
          <h1>{title}</h1>
          <p>Bu taslağı onaylamıyor musun? Silinecek ve paylaşılmayacak.</p>
          <form action={decide}>
            {hidden}
            <input type="hidden" name="action" value="reject" />
            <button
              type="submit"
              style={{ ...btn, background: "#b00020", color: "#fff" }}
            >
              Evet, sil
            </button>
          </form>
        </div>
      </main>
    );
  }

  const chosen = Math.min(Math.max(g, 1), Math.max(urls.length, 1));
  return (
    <main style={page}>
      <div style={box}>
        <h1>{title}</h1>
        <p
          style={{
            background: "#f2f5fb",
            padding: "12px 14px",
            borderRadius: 10,
          }}
        >
          {draft.reason}
        </p>
        {urls[chosen - 1] ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={urls[chosen - 1]}
            alt={`Seçenek ${chosen}`}
            style={{ width: "100%", borderRadius: 12 }}
          />
        ) : null}
        {urls.length > 1 ? (
          <p style={{ fontSize: 14 }}>
            Diğer görseller:{" "}
            {urls.map((_, i) =>
              i + 1 === chosen ? null : (
                <a
                  key={i}
                  href={`/sosyal/onay?id=${encodeURIComponent(draft.id)}&t=${encodeURIComponent(token)}&g=${i + 1}`}
                  style={{ marginRight: 12 }}
                >
                  Seçenek {i + 1}
                </a>
              ),
            )}
          </p>
        ) : null}
        <pre
          style={{
            whiteSpace: "pre-wrap",
            background: "#f7f7f7",
            padding: 12,
            borderRadius: 10,
            fontFamily: "inherit",
          }}
        >
          {draft.caption}
        </pre>
        <form action={decide} style={{ marginTop: 16 }}>
          {hidden}
          <input type="hidden" name="action" value="approve" />
          <input type="hidden" name="g" value={String(chosen)} />
          <button
            type="submit"
            style={{ ...btn, background: "#00153d", color: "#fff" }}
          >
            Bu görselle onayla
          </button>
        </form>
        <p style={{ marginTop: 14 }}>
          <a
            href={`/sosyal/onay?id=${encodeURIComponent(draft.id)}&t=${encodeURIComponent(token)}&karar=red`}
            style={{ color: "#b00020" }}
          >
            Onaylamıyorum, sil
          </a>
        </p>
      </div>
    </main>
  );
}
