// Fotoğraf hizmeti: küçültme, ekleme, silme/geri alma, temizlik, yedek için dışa/içe aktarma ve doğrulama.
import { repo } from "./repository";
import type { Photo } from "./types";
import { getStore, StoreError, type PhotoBlob } from "./photo-store";

export const MAX_INPUT_BYTES = 25 * 1024 * 1024;
export const LONG_EDGE = 1280, THUMB_EDGE = 320, TARGET_BYTES = 200 * 1024;
export const TRASH_DAYS = 30;
const DAY = 86_400_000;
export class PhotoError extends Error {}

export function fitSize(w: number, h: number, max: number): { w: number; h: number } {
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}
export const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
export const sha256Bytes = async (u: Uint8Array) => hex(await crypto.subtle.digest("SHA-256", u as BufferSource));
export function toB64(u: Uint8Array): string { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }
export const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export type Processed = { full: Uint8Array; thumb: Uint8Array; mime: string; width: number; height: number };
/** Tarayıcıda: EXIF yönünü uygular, yeniden kodlayarak GPS/EXIF'i siler, uzun kenarı 1280'e indirir, ~200 KB hedefler. */
export async function processImage(file: Blob): Promise<Processed> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { throw new PhotoError("Bu dosya bir fotoğraf olarak açılamadı."); }
  const draw = (edge: number, q: number) => new Promise<{ bytes: Uint8Array; w: number; h: number }>((res, rej) => {
    const { w, h } = fitSize(bmp.width, bmp.height, edge);
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const ctx = c.getContext("2d"); if (!ctx) { rej(new PhotoError("Fotoğraf işlenemedi.")); return; }
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h); ctx.drawImage(bmp, 0, 0, w, h);
    c.toBlob(async (b) => { if (!b) rej(new PhotoError("Fotoğraf işlenemedi.")); else res({ bytes: new Uint8Array(await b.arrayBuffer()), w, h }); }, "image/jpeg", q);
  });
  let out = await draw(LONG_EDGE, 0.82);
  for (const q of [0.7, 0.6, 0.5]) { if (out.bytes.length <= TARGET_BYTES) break; out = await draw(LONG_EDGE, q); }
  const th = await draw(THUMB_EDGE, 0.7);
  bmp.close?.();
  return { full: out.bytes, thumb: th.bytes, mime: "image/jpeg", width: out.w, height: out.h };
}

export type AddDeps = { process: (f: Blob) => Promise<Processed> };
export async function addPhoto(ownerType: Photo["ownerType"], ownerId: string, file: File | Blob, deps: AddDeps = { process: processImage }): Promise<Photo> {
  const owner = ownerType === "vehicle" ? repo.vehicles.get(ownerId) : repo.workOrders.get(ownerId);
  if (!owner) throw new PhotoError("Fotoğrafın ekleneceği kayıt bulunamadı.");
  if (file.type && !file.type.startsWith("image/")) throw new PhotoError("Yalnızca fotoğraf dosyaları eklenebilir.");
  if (file.size > MAX_INPUT_BYTES) throw new PhotoError("Fotoğraf çok büyük (en fazla 25 MB). Daha küçük bir fotoğraf seçin.");
  const p = await deps.process(file);
  const sha = await sha256Bytes(p.full);
  let rec: Photo;
  try { rec = repo.photos.create({ ownerType, ownerId, mime: p.mime, size: p.full.length, width: p.width, height: p.height, sha256: sha }); }
  catch { throw new PhotoError("Fotoğraf kaydı yazılamadı (cihaz deposu dolu olabilir). Önceki veriler korundu."); }
  try { await getStore().put({ id: rec.id, mime: p.mime, full: p.full, thumb: p.thumb, at: Date.now() }); }
  catch (e) {
    try { repo.photos.remove(rec.id); } catch { /* kayıt zaten yok */ }
    throw e instanceof StoreError ? new PhotoError(e.message) : new PhotoError("Fotoğraf kaydedilemedi. Önceki veriler korundu.");
  }
  return rec;
}
export const photosOf = (ownerType: Photo["ownerType"], ownerId: string) => repo.photos.list().filter((p) => p.ownerType === ownerType && p.ownerId === ownerId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
export const photoCountFor = (ownerId: string) => repo.photos.list().filter((p) => p.ownerId === ownerId).length;
/** Silme = çöp kutusuna taşıma (30 gün); dosya hemen silinmez. */
export const trashPhoto = (id: string) => repo.photos.archive(id);
export const untrashPhoto = (id: string) => repo.photos.restore(id);

/** Açılışta: 30 günden uzun süredir çöpte olan fotoğrafları kalıcı siler; kaydı olmayan (30 günden eski) dosyaları temizler.
 *  Son silmenin geri alma kopyasındaki dosyalara dokunulmaz. */
export async function cleanupPhotos(lastDeletePhotoIds: string[] = [], now = Date.now()): Promise<{ purged: number; orphans: number }> {
  let purged = 0, orphans = 0;
  const trashedAt = new Map<string, string>();
  for (const a of repo.auditLogs.list({ includeArchived: true })) if (a.entity === "photos" && a.action === "archive") trashedAt.set(a.entityId, a.createdAt);
  for (const p of repo.photos.list({ includeArchived: true })) {
    const t = trashedAt.get(p.id);
    if (p.archived && t && now - new Date(t).getTime() > TRASH_DAYS * DAY && !lastDeletePhotoIds.includes(p.id)) {
      try { repo.photos.remove(p.id); await getStore().delete(p.id); purged++; } catch { /* sonra yeniden denenir */ }
    }
  }
  const keep = new Set([...repo.photos.list({ includeArchived: true }).map((p) => p.id), ...lastDeletePhotoIds]);
  for (const b of await getStore().all()) if (!keep.has(b.id) && now - b.at > TRASH_DAYS * DAY) { await getStore().delete(b.id); orphans++; }
  return { purged, orphans };
}

// ---- Yedek ----
export type PhotoFile = { id: string; mime: string; sha256: string; data: string };
export async function exportPhotoFiles(records: Photo[]): Promise<{ files: PhotoFile[]; missing: string[] }> {
  const files: PhotoFile[] = [], missing: string[] = [];
  for (const r of records) {
    const b = await getStore().get(r.id);
    if (!b) { missing.push(r.id); continue; }
    files.push({ id: r.id, mime: b.mime, sha256: await sha256Bytes(b.full), data: toB64(b.full) });
  }
  return { files, missing };
}
/** Geri yüklemeden ÖNCE: her kayıt için dosya var mı, özet tutuyor mu, fazladan dosya var mı. Sorunları döndürür. */
export async function verifyPhotoFiles(records: Photo[], files: PhotoFile[]): Promise<string[]> {
  const out: string[] = [];
  const byId = new Map(files.map((f) => [f.id, f]));
  if (byId.size !== files.length) out.push("Yedekte aynı fotoğraf dosyası birden fazla kez var.");
  for (const r of records) {
    const f = byId.get(r.id);
    if (!f) { out.push(`Fotoğraf dosyası yedekte yok (${r.id.slice(0, 8)}).`); continue; }
    let bytes: Uint8Array;
    try { bytes = fromB64(f.data); } catch { out.push(`Fotoğraf dosyası okunamadı (${r.id.slice(0, 8)}).`); continue; }
    const h = await sha256Bytes(bytes);
    if (h !== f.sha256 || h !== r.sha256) out.push(`Fotoğraf bozuk: özet tutmuyor (${r.id.slice(0, 8)}).`);
  }
  const ids = new Set(records.map((r) => r.id));
  for (const f of files) if (!ids.has(f.id)) out.push(`Yedekte kaydı olmayan fotoğraf dosyası var (${f.id.slice(0, 8)}).`);
  return out;
}
export async function importPhotoFiles(files: PhotoFile[]): Promise<void> {
  for (const f of files) {
    const full = fromB64(f.data);
    const old = await getStore().get(f.id);
    const rec: PhotoBlob = { id: f.id, mime: f.mime, full, thumb: old?.thumb ?? full, at: Date.now() };
    await getStore().put(rec);
  }
}

/** Plaka listesindeki rozet: aracın kendi fotoğrafları + servislerindeki fotoğraflar (çöptekiler sayılmaz). */
export function vehiclePhotoCount(vehicleId: string): number {
  const orders = new Set(repo.workOrders.list({ includeArchived: true }).filter((w) => w.vehicleId === vehicleId).map((w) => w.id));
  return repo.photos.list().filter((p) => (p.ownerType === "vehicle" ? p.ownerId === vehicleId : orders.has(p.ownerId))).length;
}
