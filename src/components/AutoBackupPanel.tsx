import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { inputCls, selectCls } from "@/components/Field";
import {
  FREQUENCIES, FREQUENCY_LABEL, getAutoSettings, getAutoState, nextDueAt, parseTime, runAutoBackup, setAutoSettings, type Frequency,
} from "@/lib/autobackup";

type AutoFile = { name: string; size: number; createdAt: string | null; ok: boolean; reason?: string | undefined };
const when = (iso?: string | null) => (iso ? `${new Date(iso).toLocaleDateString("tr-TR")} ${new Date(iso).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}` : "—");
const size = (n: number) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);

/** Veri yedekleme > Otomatik yedekleme (yalnızca Windows uygulamasında çalışır; dosyayı ana süreç yazar). */
export function AutoBackupPanel({ onRestoreFile }: { onRestoreFile: (f: File) => void }) {
  const supported = typeof window !== "undefined" && !!window.masaustu?.autosave;
  const [, bump] = useState(0);
  const [files, setFiles] = useState<AutoFile[]>([]);
  const [dir, setDir] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    const r = await window.masaustu?.autosave?.list();
    if (!r) return;
    if (r.ok) { setFiles(r.files ?? []); setDir(r.dir ?? ""); } else setMsg({ ok: false, text: r.message ?? "Yedek listesi alınamadı." });
  };
  useEffect(() => {
    if (!supported) return;
    void refresh();
    const h = () => { bump((n) => n + 1); void refresh(); };
    window.addEventListener("anatek-autobackup", h);
    return () => window.removeEventListener("anatek-autobackup", h);
  }, [supported]);

  if (!supported) return (
    <div className="grid gap-2">
      <h2 className="text-2xl font-bold">Otomatik yedekleme</h2>
      <p className="text-muted-foreground">Otomatik yedekleme yalnızca Windows uygulamasında çalışır. Telefonda ve tabletde “Yedek oluştur” ile elle yedek alın ve dosyayı Drive gibi bir yere de kopyalayın.</p>
    </div>
  );

  const s = getAutoSettings(), st = getAutoState(), now = new Date();
  const next = nextDueAt(st.lastSuccessAt, s, now);
  const change = (patch: Parameters<typeof setAutoSettings>[0]) => { try { setAutoSettings(patch); setMsg(null); bump((n) => n + 1); } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "Kaydedilemedi." }); } };
  const runNow = async () => {
    setBusy(true); setMsg(null);
    const r = await runAutoBackup({ force: true });
    setBusy(false);
    setMsg(r.status === "ok" ? { ok: true, text: `Yedek alındı: ${r.name}` } : r.status === "failed" ? { ok: false, text: r.message ?? "Yedek alınamadı." }
      : { ok: false, text: r.reason === "no-data" ? "Henüz kayıt yok; boş veriyle yedek alınmaz." : r.reason === "running" ? "Başka bir yedekleme sürüyor." : r.reason === "busy-update" ? "Güncelleme sürerken yedek alınmaz." : "Yedek şimdi alınamadı." });
    void refresh();
  };
  const toRestore = async (name: string) => {
    const r = await window.masaustu!.autosave!.read(name);
    if (!r.ok || r.text === undefined) { setMsg({ ok: false, text: r.message ?? "Dosya okunamadı." }); return; }
    onRestoreFile(new File([r.text], name, { type: "application/json" }));
    window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
  };
  const del = async (name: string) => {
    if (!window.confirm(`“${name}” silinsin mi?`)) return;
    const r = await window.masaustu!.autosave!.remove(name);
    if (!r.ok) setMsg({ ok: false, text: r.message ?? "Silinemedi." });
    void refresh();
  };

  return (
    <div className="grid gap-4">
      <h2 className="text-2xl font-bold">Otomatik yedekleme</h2>
      <label className="flex items-center gap-3 text-lg"><Switch checked={s.enabled} onCheckedChange={(v) => change({ enabled: v })} aria-label="Otomatik yedekleme" /> <span>Otomatik yedekleme <b>{s.enabled ? "açık" : "kapalı"}</b></span></label>
      <div className="flex flex-wrap items-end gap-4">
        <label className="grid gap-1"><span className="text-base font-medium">Sıklık</span>
          <select className={`${selectCls} min-w-44`} value={s.frequency} onChange={(e) => change({ frequency: e.target.value as Frequency })}>
            {FREQUENCIES.map((f) => <option key={f} value={f}>{FREQUENCY_LABEL[f]}</option>)}
          </select></label>
        <label className="grid gap-1"><span className="text-base font-medium">Saat</span>
          <Input type="time" className={`${inputCls} w-36`} value={s.time} onChange={(e) => { if (parseTime(e.target.value)) change({ time: e.target.value }); }} /></label>
      </div>
      <ul className="grid gap-1 text-base">
        <li>Son başarılı yedek: <b>{when(st.lastSuccessAt)}</b></li>
        <li>Sonraki planlanan yedek: <b>{!s.enabled ? "Kapalı" : next.getTime() <= now.getTime() ? "Zamanı geldi (uygulama açıkken kısa süre içinde alınır)" : when(next.toISOString())}</b></li>
        <li className="text-sm text-muted-foreground">Anatek kapalıyken yedek alınamaz; zamanı geçen yedek bir sonraki açılışta tek kez alınır.</li>
        {st.lastError && <li role="alert" className="font-semibold text-destructive">Son hata: {st.lastError}</li>}
      </ul>
      <div className="flex flex-wrap gap-3">
        <Button variant="outline" disabled={busy} onClick={runNow}>{busy ? "Yedek alınıyor…" : "Şimdi otomatik yedek al"}</Button>
        <Button variant="outline" onClick={async () => { const r = await window.masaustu!.autosave!.openFolder(); if (!r.ok) setMsg({ ok: false, text: r.message ?? "Klasör açılamadı." }); }}>Yedek klasörünü aç</Button>
      </div>
      {msg && <p role="status" className={msg.ok ? "font-semibold" : "font-semibold text-destructive"}>{msg.text}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-base">
          <thead><tr className="border-b-2"><th className="py-2 pr-3">Dosya adı</th><th className="pr-3">Tarih</th><th className="pr-3">Saat</th><th className="pr-3">Boyut</th><th className="pr-3">Sonuç</th><th /></tr></thead>
          <tbody>
            {files.length === 0 && <tr><td colSpan={6} className="py-3 text-muted-foreground">Henüz otomatik yedek yok.</td></tr>}
            {files.map((f) => (
              <tr key={f.name} className="border-b">
                <td className="py-2 pr-3 break-all">{f.name}</td>
                <td className="pr-3">{f.createdAt ? new Date(f.createdAt).toLocaleDateString("tr-TR") : "—"}</td>
                <td className="pr-3">{f.createdAt ? new Date(f.createdAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }) : "—"}</td>
                <td className="pr-3">{size(f.size)}</td>
                <td className="pr-3">{f.ok ? <Badge variant="paid" className="text-xs">Geçerli</Badge> : <Badge variant="unpaid" className="text-xs" title={f.reason}>Bozuk</Badge>}</td>
                <td className="space-x-2 whitespace-nowrap">
                  {f.ok && <Button size="sm" variant="outline" onClick={() => toRestore(f.name)}>Geri yükleme ekranına gönder</Button>}
                  <Button size="sm" variant="outline" className="text-destructive" onClick={() => del(f.name)}>Sil</Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-muted-foreground">Yalnızca son 3 başarılı otomatik yedek saklanır. Elle aldığınız yedekler ve güncelleme öncesi güvenlik kopyaları bu sınıra dahil değildir. Klasör: {dir || "Belgeler\\Anatek Yedekleri\\AutoSave"}</p>
    </div>
  );
}
