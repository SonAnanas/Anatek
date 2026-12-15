import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { selectCls } from "@/components/Field";
import { useShortcuts } from "@/lib/use-shortcuts";
import { ACTIONS, actionLabel, assignBinding, comboFromEvent, conflictOf, isDefault, removeBinding, resetAction, resetAll, validateCombo } from "@/lib/shortcuts";

export function ShortcutSettings() {
  const b = useShortcuts();
  const [open, setOpen] = useState(false);
  const [action, setAction] = useState(ACTIONS[2]!.id);
  const [combo, setCombo] = useState<string | null | undefined>(undefined); // undefined: henüz basılmadı
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { document.body.dataset["capturing"] = open ? "1" : ""; return () => { document.body.dataset["capturing"] = ""; }; }, [open]);
  if (Capacitor.isNativePlatform()) return null;
  const check = combo === undefined ? null : validateCombo(combo);
  const clash = combo && check?.ok ? conflictOf(combo, action) : null;
  const start = (id?: string) => { if (id) setAction(id); setCombo(undefined); setOpen(true); setTimeout(() => box.current?.focus(), 50); };
  const onKey = (e: React.KeyboardEvent) => {
    e.preventDefault(); e.stopPropagation();
    setCombo(comboFromEvent(e.nativeEvent));
  };
  const save = () => { if (combo && check?.ok) { assignBinding(action, combo); setOpen(false); } };
  const used = ACTIONS.filter((a) => b[a.id]);
  return (
    <>
      <h2 id="kisayollar" className="text-xl font-bold">Klavye kısayolları</h2>
      <div className="grid gap-3">
        <ul className="grid gap-2">
          {used.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2">
              <kbd className="min-w-24 rounded border-2 px-2 py-1 text-center text-sm font-bold">{b[a.id]}</kbd>
              <span className="flex-1">{a.label}</span>
              <Button size="sm" variant="outline" onClick={() => start(a.id)}>Değiştir</Button>
              <Button size="sm" variant="outline" aria-label={`${a.label} kısayolunu kaldır`} onClick={() => removeBinding(a.id)}>×</Button>
              {!isDefault(a.id) && <Button size="sm" variant="ghost" onClick={() => resetAction(a.id)}>Varsayılana dön</Button>}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => start()}>+ Kısayol ekle</Button>
          <Button variant="outline" onClick={() => { if (window.confirm("Tüm kısayollar varsayılana dönsün mü?")) resetAll(); }}>Tümünü varsayılana döndür</Button>
        </div>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Kısayol ata</DialogTitle><DialogDescription>İşlemi seçin, sonra kutuya tıklayıp istediğiniz tuşlara basın.</DialogDescription></DialogHeader>
          <label className="grid gap-1 font-semibold">İşlem
            <select aria-label="İşlem" className={selectCls} value={action} onChange={(e) => setAction(e.target.value)}>
              {ACTIONS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
            </select>
          </label>
          <div ref={box} role="textbox" tabIndex={0} aria-label="Kısayol tuşları" onKeyDown={onKey}
            className="rounded border-2 px-3 py-4 text-center text-xl font-bold outline-none focus:ring-2">
            {combo === undefined ? "Tuşlara basın…" : combo === null ? "…" : combo.startsWith("?") ? "Geçersiz tuş" : combo}
          </div>
          {check && !check.ok && <p role="alert" className="text-destructive">{check.message}</p>}
          {clash && <p role="alert" className="font-semibold">Bu kısayol şu an “{actionLabel(clash)}” işleminde; kaydederseniz oradan alınır.</p>}
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setOpen(false)}>Vazgeç</Button><Button disabled={!combo || !check?.ok} onClick={save}>Kaydet</Button></div>
        </DialogContent>
      </Dialog>
    </>
  );
}
