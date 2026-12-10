import { NextResponse } from "next/server";
import {
  ADMIN_COOKIE,
  adminCookieOptions,
  adminPasswordConfigured,
  adminSessionToken,
  verifyAdminPassword,
} from "@/lib/admin/auth";
import {
  ADMIN_LOGIN_BLOCK_MIN,
  reserveAdminLogin,
} from "@/lib/admin/login-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!adminPasswordConfigured()) {
    return NextResponse.json(
      { error: "ADMIN_PASSWORD tanımlı değil" },
      { status: 503 },
    );
  }

  let password = "";
  try {
    const body = (await request.json()) as { password?: string };
    password = body.password?.trim() ?? "";
  } catch {
    return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  }

  const attempt = await reserveAdminLogin(request);
  if (!attempt.allowed) {
    return NextResponse.json(
      { error: `Çok fazla yanlış deneme. ${ADMIN_LOGIN_BLOCK_MIN} dakika sonra tekrar dene.` },
      { status: 429 },
    );
  }

  if (!verifyAdminPassword(password)) {
    return NextResponse.json({ error: "Şifre hatalı" }, { status: 401 });
  }

  const token = adminSessionToken();
  if (!token) {
    return NextResponse.json({ error: "Oturum oluşturulamadı" }, { status: 503 });
  }

  await attempt.clear();
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_COOKIE, token, adminCookieOptions);
  return res;
}
