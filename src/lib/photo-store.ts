// Fotoğraf dosyalarının ikili deposu (IndexedDB). Kayıtlarda yalnızca küçük bilgi (Photo) tutulur; dosyalar burada durur.
export type PhotoBlob = { id: string; mime: string; full: Uint8Array; thumb: Uint8Array; at: number };
export interface BlobStore {
  put(b: PhotoBlob): Promise<void>;
  get(id: string): Promise<PhotoBlob | undefined>;
  delete(id: string): Promise<void>;
  all(): Promise<{ id: string; at: number }[]>;
}
export class StoreError extends Error { constructor(msg: string, public code: "QUOTA" | "UNAVAILABLE" | "IO") { super(msg); } }

const DB = "anatek-photos", STORE = "blobs";
function wrap(e: unknown): StoreError {
  const n = (e as { name?: string } | null)?.name;
  if (n === "QuotaExceededError") return new StoreError("Cihazda boş alan yetmedi, fotoğraf kaydedilemedi. Yer açıp tekrar deneyin; önceki veriler korundu.", "QUOTA");
  return new StoreError("Fotoğraf deposuna yazılamadı. Önceki veriler korundu.", "IO");
}
function openDb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    if (typeof indexedDB === "undefined") { rej(new StoreError("Bu cihazda fotoğraf deposu kullanılamıyor.", "UNAVAILABLE")); return; }
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: "id" }); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(wrap(r.error));
  });
}
const req = <T,>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(wrap(r.error)); });
function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then((db) => new Promise<T>((res, rej) => {
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); res(r.result); };
    t.onerror = t.onabort = () => { db.close(); rej(wrap(t.error)); };
  }));
}
export const idbStore: BlobStore = {
  put: (b) => tx("readwrite", (s) => s.put(b)).then(() => undefined),
  get: (id) => tx("readonly", (s) => s.get(id)) as Promise<PhotoBlob | undefined>,
  delete: (id) => tx("readwrite", (s) => s.delete(id)).then(() => undefined),
  all: async () => ((await tx("readonly", (s) => s.getAll())) as PhotoBlob[]).map((b) => ({ id: b.id, at: b.at })),
};
export function memoryStore(): BlobStore & { map: Map<string, PhotoBlob> } {
  const map = new Map<string, PhotoBlob>();
  return { map, put: async (b) => { map.set(b.id, b); }, get: async (id) => map.get(id), delete: async (id) => { map.delete(id); }, all: async () => [...map.values()].map((b) => ({ id: b.id, at: b.at })) };
}
let current: BlobStore = idbStore;
export const getStore = () => current;
export const setStore = (s: BlobStore) => { current = s; };
