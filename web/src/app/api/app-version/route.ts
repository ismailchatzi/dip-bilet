import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Mobil zorunlu güncelleme. minVersion’dan düşük build açılışta engellenir.
 * Yeni mağaza sürümü yayınlanınca burayı ve app.json version’ı yükselt.
 */
const MIN_VERSION_IOS = "1.0.2";
/** Android 1.0.2 Google Play onayını bekliyor; onaylanınca bunu da "1.0.2" yap. */
const MIN_VERSION_ANDROID = "1.0.1";

export async function GET(request: Request) {
  // React Native fetch: Android "okhttp/…", iOS "CFNetwork/… Darwin/…".
  const ua = request.headers.get("user-agent") ?? "";
  const isAndroid = /okhttp|android/i.test(ua);
  return NextResponse.json(
    {
      minVersion: isAndroid ? MIN_VERSION_ANDROID : MIN_VERSION_IOS,
      iosStoreUrl: "https://apps.apple.com/tr/app/dip-bilet/id6828823114",
      androidStoreUrl:
        "https://play.google.com/store/apps/details?id=com.dipbilet.app",
      message:
        "Dip Bilet’in yeni sürümü var. Devam etmek için uygulamayı güncelle.",
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
