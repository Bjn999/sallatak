const SLUG_CHARSET = "abcdefghjkmnpqrstuvwxyz23456789";

/**
 * يولّد كوداً عشوائياً آمناً للمتجر بطول 10 منازل (حروف صغيرة + أرقام بدون الأحرف المربكة)
 */
export function generateStoreCode(length = 10): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  let out = "";
  for (let i = 0; i < length; i++) {
    out += SLUG_CHARSET[bytes[i] % SLUG_CHARSET.length];
  }
  return out;
}
