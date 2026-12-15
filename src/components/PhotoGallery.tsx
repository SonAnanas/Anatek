import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useRepo } from "@/hooks/use-repo";
import { addPhoto, PhotoError, photosOf, trashPhoto, untrashPhoto } from "@/lib/photos";
import { getStore } from "@/lib/photo-store";
import { repo } from "@/lib/repository";
import type { Photo } from "@/lib/types";

const cache = new Map<string, string>();
async function urlOf(id: string, kind: "thumb" | "full"): Promise<string | null> {
  const k = id + kind; const hit = cache.get(k); if (hit) return hit;
  const b = await getStore().get(id); if (!b) return null;
  const u = URL.createObjectURL(new Blob([kind === "thumb" ? b.thumb : b.full] as BlobPart[], { type: b.mime }));
  if (kind === "full") { if (cache.size > 12) for (const [kk, v] of cache) if (kk.endsWith("full")) { URL.revokeObjectURL(v); cache.delete(kk); break; } }
  cache.set(k, u); return u;
}
function Thumb({ id, onClick }: { id: string; onClick: () => void }) {
  const [u, setU] = useState<string | null | undefined>(undefined);
  useEffect(() => { let on = true; void urlOf(id, "thumb").then((x) => on && setU(x)); return () => { on = false; }; }, [id]);
  return (
    <button type="button" onClick={onClick} aria-label="Fotoğrafı büyüt" className="aspect-square w-24 overflow-hidden rounded border-2 bg-muted sm:w-28">
      {u ? <img src={u} alt="Servis fotoğrafı" className="h-full w-full object-cover" /> : <span className="p-1 text-xs text-muted-foreground">{u === null ? "Dosya bulunamadı" : "…"}</span>}
    </button>
  );
}
function Big({ id, onClose }: { id: string | null; onClose: () => void }) {
  const [u, setU] = useState<string | null>(null);
  useEffect(() => { setU(null); if (id) void urlOf(id, "full").then(setU); }, [id]);
  return (
    <Dialog open={!!id} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl"><DialogHeader><DialogTitle>Fotoğraf</DialogTitle></DialogHeader>
        {u ? <img src={u} alt="Büyük fotoğraf" className="max-h-[70vh] w-full object-contain" /> : <p>Yükleniyor…</p>}</DialogContent>
    </Dialog>
  );
}

/** Servis veya araç kaydının fotoğrafları. Kamera ve dosya seçici ayrı düğmelerdir; kamera çalışmazsa dosya seçici kalır. */
export function PhotoGallery({ ownerType, ownerId }: { ownerType: Photo["ownerType"]; ownerId: string }) {
  const { data } = useRepo(() => ({ list: photosOf(ownerType, ownerId), trash: repo.photos.list({ includeArchived: true }).filter((p) => p.archived && p.ownerId === ownerId).length }), { list: [] as Photo[], trash: 0 }, [ownerId]);
  const [busy, setBusy] = useState(false);
  const [big, setBig] = useState<string | null>(null);
  const [warn, setWarn] = useState<string | null>(null);
  const cam = useRef<HTMLInputElement>(null), pick = useRef<HTMLInputElement>(null);
  useEffect(() => {
    void navigator.storage?.estimate?.().then((e) => { if (e.quota && e.usage && e.usage / e.quota > 0.8) setWarn("Cihazda alan azalıyor. Eski fotoğrafları yedekleyip silin, yoksa yenileri kaydedilemeyebilir."); }).catch(() => undefined);
  }, [data.list.length]);
  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    for (const f of Array.from(files)) {
      try { await addPhoto(ownerType, ownerId, f); }
      catch (e) { toast.error(e instanceof PhotoError ? e.message : "Fotoğraf eklenemedi. Önceki veriler korundu."); }
    }
    setBusy(false);
    if (cam.current) cam.current.value = ""; if (pick.current) pick.current.value = "";
  };
  const del = (p: Photo) => {
    trashPhoto(p.id);
    toast("Fotoğraf silindi", { action: { label: "Geri al", onClick: () => untrashPhoto(p.id) }, duration: 8000 });
  };
  return (
    <div className="grid gap-2">
      <h3 className="text-lg font-bold">Fotoğraflar ({data.list.length})</h3>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={() => cam.current?.click()}>Kamera</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => pick.current?.click()}>Dosyadan seç</Button>
        <input ref={cam} type="file" accept="image/*" capture="environment" className="sr-only" aria-label="Kamerayla fotoğraf çek" onChange={(e) => void onFiles(e.target.files)} />
        <input ref={pick} type="file" accept="image/*" multiple className="sr-only" aria-label="Dosyadan fotoğraf seç" onChange={(e) => void onFiles(e.target.files)} />
      </div>
      {busy && <p role="status">Fotoğraf küçültülüp kaydediliyor…</p>}
      {warn && <p role="alert" className="font-semibold text-destructive">{warn}</p>}
      <div className="flex flex-wrap gap-2">
        {data.list.map((p) => (
          <div key={p.id} className="grid gap-1"><Thumb id={p.id} onClick={() => setBig(p.id)} />
            <button type="button" className="text-sm text-destructive underline" onClick={() => del(p)}>Sil</button></div>
        ))}
        {data.list.length === 0 && <p className="text-sm text-muted-foreground">Henüz fotoğraf yok.</p>}
      </div>
      {data.trash > 0 && <p className="text-sm text-muted-foreground">{data.trash} silinmiş fotoğraf 30 gün çöpte tutulur.</p>}
      <Big id={big} onClose={() => setBig(null)} />
    </div>
  );
}
