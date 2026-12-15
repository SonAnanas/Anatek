import { beforeEach, describe, expect, it } from "vitest";
import { addPhoto, cleanupPhotos, exportPhotoFiles, fitSize, photosOf, trashPhoto, untrashPhoto, vehiclePhotoCount, verifyPhotoFiles, type Processed } from "./photos";
import { memoryStore, setStore } from "./photo-store";
import { applyRestore, createBackup, prepareRestore, undoLastRestore, takeSafetySnapshot } from "./backup";
import { deleteVehicle, readAllTables, repo, undoLastDelete, lastDeletePhotoIds } from "./repository";

const proc = (n = 1): (() => Promise<Processed>) => async () => ({ full: new Uint8Array([1, 2, 3, n]), thumb: new Uint8Array([9, n]), mime: "image/jpeg", width: 10, height: 10 });
const file = (size = 10) => ({ type: "image/jpeg", size }) as File;
let store = memoryStore();
function seed() {
  const c = repo.customers.create({ firstName: "A", lastName: "B", phone: "05321112233" });
  const v = repo.vehicles.create({ customerId: c.id, plate: "34ABC123", brand: "R", model: "C", type: "Otomobil" } as never);
  return { c, v };
}
beforeEach(() => { localStorage.clear(); store = memoryStore(); setStore(store); });

describe("fotoğraflar", () => {
  it("küçültme boyutu uzun kenarı sınırlar", () => { expect(fitSize(4000, 3000, 1280)).toEqual({ w: 1280, h: 960 }); expect(fitSize(800, 600, 1280)).toEqual({ w: 800, h: 600 }); });
  it("ekler, sayar, çöpe atar ve geri alır", async () => {
    const { v } = seed();
    const p = await addPhoto("vehicle", v.id, file(), { process: proc() });
    expect(photosOf("vehicle", v.id)).toHaveLength(1); expect(vehiclePhotoCount(v.id)).toBe(1);
    expect(store.map.has(p.id)).toBe(true);
    trashPhoto(p.id); expect(vehiclePhotoCount(v.id)).toBe(0); expect(store.map.has(p.id)).toBe(true);
    untrashPhoto(p.id); expect(vehiclePhotoCount(v.id)).toBe(1);
  });
  it("kötü girişleri reddeder; dosya yazılamazsa kayıt kalmaz", async () => {
    const { v } = seed();
    await expect(addPhoto("vehicle", v.id, { type: "application/pdf", size: 5 } as File, { process: proc() })).rejects.toThrow(/fotoğraf/i);
    await expect(addPhoto("vehicle", v.id, file(30 * 1024 * 1024), { process: proc() })).rejects.toThrow(/büyük/);
    setStore({ ...store, put: async () => { const e = new Error("q"); e.name = "QuotaExceededError"; throw Object.assign(new Error("Cihazda boş alan yetmedi"), { code: "QUOTA" }); } } as never);
    await expect(addPhoto("vehicle", v.id, file(), { process: proc() })).rejects.toThrow(/alan|kaydedilemedi/);
    expect(repo.photos.list({ includeArchived: true })).toHaveLength(0);
  });
  it("araç silinince fotoğraf kaydı gider, geri alınca döner, dosya kalır", async () => {
    const { v } = seed();
    const p = await addPhoto("vehicle", v.id, file(), { process: proc() });
    deleteVehicle(v.id);
    expect(repo.photos.list({ includeArchived: true })).toHaveLength(0);
    expect(lastDeletePhotoIds()).toEqual([p.id]); expect(store.map.has(p.id)).toBe(true);
    undoLastDelete();
    expect(photosOf("vehicle", v.id)).toHaveLength(1);
  });
  it("temizlik: 30 günden eski çöp silinir, son silmedeki dosya korunur", async () => {
    const { v } = seed();
    const a = await addPhoto("vehicle", v.id, file(), { process: proc(1) });
    const b = await addPhoto("vehicle", v.id, file(), { process: proc(2) });
    trashPhoto(a.id);
    const later = Date.now() + 31 * 86_400_000;
    store.map.set("yetim", { id: "yetim", mime: "x", full: new Uint8Array([1]), thumb: new Uint8Array([1]), at: Date.now() });
    const r = await cleanupPhotos([], later);
    expect(r.purged).toBe(1); expect(r.orphans).toBe(1);
    expect(store.map.has(a.id)).toBe(false); expect(store.map.has(b.id)).toBe(true);
  });
});

describe("fotoğraflı yedek", () => {
  it("yedekle → sil → geri yükle: fotoğraf geri gelir; şifreli de çalışır", async () => {
    const { v } = seed();
    const p = await addPhoto("vehicle", v.id, file(), { process: proc(7) });
    const text = await createBackup("parola12");
    expect(JSON.parse(text).photos.files).toBe(1);
    expect(text).not.toContain("photoFiles");
    store.map.clear(); repo.photos.remove(p.id);
    const prep = await prepareRestore(text, "parola12");
    expect(prep.photoFiles).toHaveLength(1);
    await applyRestore(prep.data, undefined, prep.photoFiles);
    expect(photosOf("vehicle", v.id)).toHaveLength(1);
    expect(Array.from((await store.get(p.id))!.full)).toEqual([1, 2, 3, 7]);
  });
  it("fotoğrafsız yedek açıkça işaretlenir ve fotoğraf içermez", async () => {
    const { v } = seed(); await addPhoto("vehicle", v.id, file(), { process: proc() });
    const t = JSON.parse(await createBackup("", readAllTables(), { photos: "omit" }));
    expect(t.photos.mode).toBe("omitted"); expect(t.counts.photos).toBe(0);
  });
  it("bozuk veya eksik fotoğraf geri yüklemeyi başlatmaz, veri değişmez", async () => {
    const { v } = seed(); const p = await addPhoto("vehicle", v.id, file(), { process: proc() });
    const f = JSON.parse(await createBackup(""));
    const inner = JSON.parse(f.payload);
    inner.photoFiles[0].data = btoa("bozuk");
    const bad = JSON.stringify(inner);
    const sha = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(bad))), (x) => x.toString(16).padStart(2, "0")).join("");
    await expect(prepareRestore(JSON.stringify({ ...f, payload: bad, sha256: sha }))).rejects.toThrow(/fotoğraf/i);
    inner.photoFiles = [];
    const none = JSON.stringify(inner);
    const sha2 = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(none))), (x) => x.toString(16).padStart(2, "0")).join("");
    await expect(prepareRestore(JSON.stringify({ ...f, payload: none, sha256: sha2 }))).rejects.toThrow(/yedekte yok|doğrulanamadı/);
    expect(photosOf("vehicle", v.id)).toHaveLength(1); expect(p.id).toBeTruthy();
  });
  it("eksik dosyası olan kayıt yedeğe girmez ve uyarı sayılır", async () => {
    const { v } = seed(); const p = await addPhoto("vehicle", v.id, file(), { process: proc() });
    store.map.delete(p.id);
    const f = JSON.parse(await createBackup(""));
    expect(f.photos.missing).toBe(1); expect(f.counts.photos).toBe(0);
  });
  it("güvenlik kopyası fotoğraf kayıtlarını korur; geri yükleme geri alınınca fotoğraf döner", async () => {
    const { v } = seed(); await addPhoto("vehicle", v.id, file(), { process: proc() });
    const full = await createBackup("", readAllTables(), { photos: "omit" });
    const { stored } = await takeSafetySnapshot(); expect(stored).toBe(true);
    const prep = await prepareRestore(full);
    await applyRestore(prep.data, undefined, prep.photoFiles);
    expect(photosOf("vehicle", v.id)).toHaveLength(0);
    await undoLastRestore();
    expect(photosOf("vehicle", v.id)).toHaveLength(1);
  });
  it("özet doğrulaması", async () => {
    const { v } = seed(); const p = await addPhoto("vehicle", v.id, file(), { process: proc() });
    const { files } = await exportPhotoFiles([p]);
    expect(await verifyPhotoFiles([p], files)).toEqual([]);
    expect((await verifyPhotoFiles([p], [])).length).toBe(1);
  });
});
