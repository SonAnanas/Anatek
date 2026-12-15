/** Kullanıcının yazdığı bağlantıyı düzeltir (https:// ekler). */
export function normalizeLink(s: string): string {
  const t = s.trim();
  if (!t) return "";
  return /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : "https://" + t;
}
/** Boş geçerlidir (alan isteğe bağlı). Hata varsa Türkçe mesaj döner, yoksa null. */
export function validateLink(s: string): string | null {
  const t = s.trim();
  if (!t) return null;
  if (/\s/.test(t)) return "Bağlantıda boşluk olamaz.";
  const n = normalizeLink(t);
  let u: URL;
  try { u = new URL(n); } catch { return "Geçerli bir web adresi yazın (örn. kayao.to/yorum)."; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "Yalnızca http veya https ile başlayan bağlantılar kullanılabilir.";
  if (!u.hostname.includes(".")) return "Geçerli bir web adresi yazın (örn. kayao.to/yorum).";
  return null;
}
