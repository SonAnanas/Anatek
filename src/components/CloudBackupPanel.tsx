import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { inputCls, selectCls } from "@/components/Field";
import { CLOUD_PW, getCloudSettings, getCloudState, KEEP_OPTIONS, runCloudBackup, setCloudSettings } from "@/lib/cloudbackup";
import { CLOUD_TARGETS } from "@/lib/backup-targets";

type CFile = { name: string; size: number; createdAt: string | null; ok: boolean; reason?: string | undefined };
const when = (iso?: string | null) => (iso ? `${new Date(iso).toLocaleDateString("tr-TR")} ${new Date(iso).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}` : "—");
const size = (n: number) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);
const gb = (n: number) => `${(n / 1073741824).toFixed(1)} GB`;

/** Veri yedekleme > Bulut yedekleme (yalnızca Windows uygulaması). */
export function CloudBackupPanel({ onRestoreFile }: { onRestoreFile: (f: File) => void }) {
  const api = typeof window !== "undefined" ? window.masaustu?.cloud : undefined;
  const [, bump] = useState(0);
  const [folder, setFolder] = useState<string | null>(null);
  const [free, setFree] = useState<number | null>(null);
  const [files, setFiles] = useState<CFile[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [pw1, setPw1] = useState(""), [pw2, setPw2] = useState("");
  const [hasPw, setHasPw] = useState(false), [pwAvail, setPwAvail] = useState(true);

  const refresh = async () => {
    const c = await api?.getConfig(); if (!c) return;
    setFolder(c.folder ?? null); setFree(c.free ?? null);
    if (c.folder) { const l = await api?.list(); if (l?.ok) setFiles(l.files ?? []); } else setFiles([]);
    const h = await window.masaustu?.secrets?.has(CLOUD_PW); setHasPw(!!h?.has);
    const a = await window.masaustu?.secrets?.available(); setPwAvail(a?.available !== false);
  };
  useEffect(() => {
    if (!api) return;
    void refresh();
    const h = () => { bump((n) => n + 1); void refresh(); };
    window.addEventListener("anatek-cloudbackup", h);
    return () => window.removeEventListener("anatek-cloudbackup", h);
  }, [api]);

  if (!api) return (
    <div className="grid gap-2">
      <h2 className="text-2xl font-bold">Bulut yedekleme</h2>
      <p className="text-muted-foreground">Bulut yedekleme yalnızca Windows uygulamasında çalışır. Telefonda “Yedek oluştur” ile aldığınız dosyayı Drive gibi bir yere kendiniz kopyalayın.</p>
    </div>
  );
  const s = getCloudSettings(), st = getCloudState();
  const change = (p: Parameters<typeof setCloudSettings>[0]) => { setCloudSettings(p); bump((n) => n + 1); };
  const pick = async () => { const r = await api.pickFolder(); if (r.ok && !r.cancelled) { setMsg(null); await refresh(); } else if (!r.ok) setMsg({ ok: false, text: r.message ?? "Klasör seçilemedi." }); };
  const run = async () => {
    setBusy(true); setMsg(null);
    const r = await runCloudBackup({ force: true }); setBusy(false);
    setMsg(r.status === "ok" ? { ok: true, text: `Buluta yedek yazıldı: ${r.name}. Yükleme, bulut uygulamanız tarafından yapılır.` } : { ok: false, text: r.message ?? (r.reason === "no-data" ? "Henüz kayıt yok; boş veriyle yedek alınmaz." : "Yedek alınamadı.") });
    void refresh();
  };
  const savePw = async () => {
    if (pw1.length < 8) { setMsg({ ok: false, text: "Parola en az 8 karakter olmalı." }); return; }
    if (pw1 !== pw2) { setMsg({ ok: false, text: "İki parola aynı değil." }); return; }
    const r = await window.masaustu!.secrets!.set(CLOUD_PW, pw1);
    if (!r.ok) { setMsg({ ok: false, text: r.message ?? "Parola kaydedilemedi." }); return; }
    setPw1(""); setPw2(""); setPwOpen(false); setMsg({ ok: true, text: "Parola bu bilgisayarda güvenli şekilde saklandı." }); void refresh();
  };
  const toRestore = async (name: string) => {
    const r = await api.read(name);
    if (!r.ok || r.text === undefined) { setMsg({ ok: false, text: r.message ?? "Dosya okunamadı." }); return; }
    onRestoreFile(new File([r.text], name, { type: "application/json" }));
    window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
  };
  const del = async (name: string) => { if (!window.confirm(`“${name}” silinsin mi?`)) return; const r = await api.remove(name); if (!r.ok) setMsg({ ok: false, text: r.message ?? "Silinemedi." }); void refresh(); };

  return (
    <div className="grid gap-4">
      <h2 className="text-2xl font-bold">Bulut yedekleme</h2>
      <ul className="grid gap-1 text-base">
        {CLOUD_TARGETS.filter((t) => t.implemented).map((t) => (
          <li key={t.id}><b>{t.label}</b> {t.implemented ? <Badge variant="paid" className="text-xs">Çalışıyor</Badge> : <Badge variant="unpaid" className="text-xs">Hazırlık</Badge>}
            <span className="block text-sm text-muted-foreground">{t.note}</span></li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">MEGA, Google Drive ve OneDrive için bilgisayarınıza o servisin masaüstü uygulamasını kurun ve klasörünü aşağıdan seçin.</p>
      <div className="grid gap-1">
        <span className="text-base font-medium">Bulut klasörü</span>
        <span className="break-all">{folder ?? "Seçilmedi"}</span>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={pick}>{folder ? "Klasörü değiştir" : "Klasör seç"}</Button>
          {folder && <Button variant="outline" onClick={async () => { const r = await api.openFolder(); if (!r.ok) setMsg({ ok: false, text: r.message ?? "Açılamadı." }); }}>Klasörü aç</Button>}
          {folder && <Button variant="outline" onClick={async () => { await api.clear(); void refresh(); }}>Bağlantıyı kaldır</Button>}
        </div>
        {free !== null && <span className="text-sm text-muted-foreground">Bu klasörün bulunduğu diskte boş alan: {gb(free)}. Bulut hesabınızdaki kotayı (örn. MEGA 20 GB) Anatek göremez; bulut uygulamanızdan bakın.</span>}
      </div>
      <label className="flex items-center gap-3 text-lg"><Switch checked={s.enabled} onCheckedChange={(v) => change({ enabled: v })} aria-label="Otomatik yedekten sonra buluta kopyala" /> <span>Otomatik yedekten sonra buluta da kopyala</span></label>
      <label className="flex items-center gap-3 text-lg"><Switch checked={s.encrypt} onCheckedChange={(v) => change({ encrypt: v })} aria-label="Bulut yedeğini şifrele" /> <span>Buluta gidecek yedeği şifrele (önerilir)</span></label>
      {s.encrypt && (
        <div className="grid gap-1">
          <span>Parola: <b>{hasPw ? "belirlendi" : "belirlenmedi"}</b></span>
          {!pwAvail && <span role="alert" className="text-sm text-destructive">Bu bilgisayarda güvenli parola deposu yok; parola kaydedilemez. Şifrelemeyi kapatmadan bulut yedeği alınamaz.</span>}
          <div><Button variant="outline" disabled={!pwAvail} onClick={() => setPwOpen(true)}>{hasPw ? "Parolayı değiştir" : "Parola belirle"}</Button></div>
          <span className="text-sm text-muted-foreground">Parolayı unutursanız bulut yedeğini kimse açamaz. Bir yere not edin.</span>
        </div>
      )}
      <label className="grid gap-1"><span className="text-base font-medium">Bulutta saklanacak yedek sayısı</span>
        <select className={`${selectCls} w-40`} value={s.keep} onChange={(e) => change({ keep: Number(e.target.value) })}>{KEEP_OPTIONS.map((k) => <option key={k} value={k}>Son {k}</option>)}</select></label>
      <ul className="text-base">
        <li>Son başarılı bulut yedeği: <b>{when(st.lastSuccessAt)}</b></li>
        {st.lastError && <li role="alert" className="font-semibold text-destructive">Son hata: {st.lastError}</li>}
      </ul>
      <div><Button disabled={busy} onClick={run}>{busy ? "Yedek alınıyor…" : "Şimdi buluta yedekle"}</Button></div>
      {msg && <p role="status" className={msg.ok ? "font-semibold" : "font-semibold text-destructive"}>{msg.text}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-base">
          <thead><tr className="border-b-2"><th className="py-2 pr-3">Dosya adı</th><th className="pr-3">Tarih</th><th className="pr-3">Boyut</th><th className="pr-3">Sonuç</th><th /></tr></thead>
          <tbody>
            {files.length === 0 && <tr><td colSpan={5} className="py-3 text-muted-foreground">Henüz bulut yedeği yok.</td></tr>}
            {files.map((f) => (
              <tr key={f.name} className="border-b">
                <td className="py-2 pr-3 break-all">{f.name}</td><td className="pr-3">{when(f.createdAt)}</td><td className="pr-3">{size(f.size)}</td>
                <td className="pr-3">{f.ok ? <Badge variant="paid" className="text-xs">Geçerli</Badge> : <Badge variant="unpaid" className="text-xs" title={f.reason}>Bozuk</Badge>}</td>
                <td className="space-x-2 whitespace-nowrap">{f.ok && <Button size="sm" variant="outline" onClick={() => toRestore(f.name)}>Geri yükleme ekranına gönder</Button>}<Button size="sm" variant="outline" className="text-destructive" onClick={() => del(f.name)}>Sil</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Dialog open={pwOpen} onOpenChange={setPwOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Bulut yedek parolası</DialogTitle><DialogDescription>En az 8 karakter. Unutulursa kurtarılamaz.</DialogDescription></DialogHeader>
          <Input type="password" aria-label="Parola" className={inputCls} value={pw1} onChange={(e) => setPw1(e.target.value)} autoComplete="new-password" />
          <Input type="password" aria-label="Parola tekrar" className={inputCls} value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setPwOpen(false)}>Vazgeç</Button><Button onClick={savePw}>Kaydet</Button></div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
