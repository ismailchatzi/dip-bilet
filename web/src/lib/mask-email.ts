/** Loglarda açık e-posta durmasın: "ismail@gmail.com" → "i***@gmail.com". Metnin içindekileri de maskeler. */
export function maskEmail(text: string | null | undefined): string | null {
  if (!text) return null;
  return text.replace(
    /([A-Z0-9])[A-Z0-9._%+-]*@([A-Z0-9.-]+\.[A-Z]{2,})/gi,
    "$1***@$2",
  );
}
