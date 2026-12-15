// "Güncelleme var mı?": indirme sayfasındaki güncel sürüm (version.json) ile yüklü sürüm karşılaştırılır.
// Sayfadaki sürüm yüklüden büyükse güncel değildir ve kullanıcı sayfaya yönlendirilir. GitHub API'si kullanılmaz (hız sınırı yok).
import { BUILD_INFO } from "./build-info";

export type UpdateState = {
  state: "current" | "newer" | "unknown"; message: string;
  latest?: string | undefined; latestBuild?: string | undefined; publishedAt?: string | undefined; notes?: string | undefined; pageUrl?: string | undefined;
};

/** 1.2.10 > 1.2.9 gibi sayısal karşılaştırma: -1, 0, 1. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.split(".").map((x) => parseInt(x, 10) || 0);
  const pa = parts(a), pb = parts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] ?? 0) - (pb[i] ?? 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}
export function pageUrlOf(repo: string): string {
  const [o, r] = repo.split("/");
  return o && r ? `https://${o.toLowerCase()}.github.io/${r}/` : "";
}
type PageInfo = { version?: unknown; build?: unknown; publishedAt?: unknown; notes?: unknown };
export function compareWithPage(installed: string, page: PageInfo, pageUrl: string): UpdateState {
  if (typeof page.version !== "string" || !/^\d+(\.\d+)*$/.test(page.version)) return { state: "unknown", message: "Sayfadaki sürüm bilgisi okunamadı.", pageUrl };
  const extra = {
    latest: page.version, pageUrl,
    latestBuild: typeof page.build === "string" ? page.build : undefined,
    publishedAt: typeof page.publishedAt === "string" ? page.publishedAt : undefined,
    notes: typeof page.notes === "string" && page.notes.trim() ? page.notes.trim() : undefined,
  };
  const c = compareVersions(page.version, installed);
  if (c > 0) return { state: "newer", message: `Yeni sürüm var: ${page.version} (sizde ${installed}). İndirme sayfasından yeni dosyayı indirin; verileriniz korunur.`, ...extra };
  if (c === 0) return { state: "current", message: `Güncelsiniz (sürüm ${installed}).`, ...extra };
  return { state: "current", message: `Güncelsiniz (sayfadaki sürüm ${page.version} sizinkinden eski görünüyor).`, ...extra };
}
export async function checkForUpdate(fetchFn: typeof fetch = fetch, repo: string = BUILD_INFO.repo, version: string = BUILD_INFO.version): Promise<UpdateState> {
  const pageUrl = pageUrlOf(repo);
  if (!pageUrl) return { state: "unknown", message: "Bu sürümde depo bilgisi yok; güncelleme kontrol edilemiyor." };
  try {
    const r = await fetchFn(`${pageUrl}version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return { state: "unknown", pageUrl, message: r.status === 404 ? "İndirme sayfası henüz yayınlanmamış (sürüm bilgisi bulunamadı)." : `Sayfadaki sürüm bilgisi alınamadı (hata ${r.status}).` };
    return compareWithPage(version, (await r.json()) as PageInfo, pageUrl);
  } catch { return { state: "unknown", pageUrl, message: "Güncelleme kontrol edilemedi (internet var mı?)." }; }
}

// ---- Arka planda kontrol (günde en fazla iki kez) ve Genel bakış uyarısı için saklanan sonuç ----
const UPDATE_KEY = "otoservis:update-info";
const EVERY = 12 * 3600_000;
export type StoredUpdate = { at: number; state: "current" | "newer"; latest?: string | undefined; publishedAt?: string | undefined };
export function getStoredUpdate(): StoredUpdate | null {
  try { const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(UPDATE_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
export async function maybeCheckUpdate(fetchFn: typeof fetch = fetch, now = Date.now(), repo: string = BUILD_INFO.repo, version: string = BUILD_INFO.version): Promise<StoredUpdate | null> {
  if (!repo || typeof localStorage === "undefined") return null;
  const old = getStoredUpdate();
  if (old && now - old.at < EVERY) return old;
  const r = await checkForUpdate(fetchFn, repo, version);
  if (r.state === "unknown") return old; // ulaşılamadıysa kaydetme: bir sonraki açılışta yeniden denenir
  const s: StoredUpdate = { at: now, state: r.state, latest: r.latest, publishedAt: r.publishedAt };
  try { localStorage.setItem(UPDATE_KEY, JSON.stringify(s)); window.dispatchEvent(new Event("anatek-update")); } catch { /* saklanamazsa uyarı çıkmaz */ }
  return s;
}
