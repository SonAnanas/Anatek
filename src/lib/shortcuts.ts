/** Özelleştirilebilir klavye kısayolları. Yalnızca varsayılandan farklı olanlar kaydedilir. */
export type ActionId = string;
export const ACTIONS: { id: ActionId; label: string; def: string }[] = [
  { id: "plateSearch", label: "Plaka ara", def: "Ctrl+F" },
  { id: "newService", label: "Yeni servis kaydı", def: "Ctrl+N" },
  { id: "newCustomer", label: "Yeni müşteri ekle", def: "" },
  { id: "newVehicle", label: "Yeni araç ekle", def: "" },
  { id: "save", label: "Açık formu kaydet", def: "Ctrl+S" },
  { id: "theme", label: "Açık/koyu tema", def: "" },
  { id: "go:/", label: "Genel bakış sayfası", def: "" },
  { id: "go:/servis", label: "Servis işlemleri sayfası", def: "" },
  { id: "go:/musteriler", label: "Müşteriler sayfası", def: "" },
  { id: "go:/araclar", label: "Araçlar sayfası", def: "" },
  { id: "go:/odemeler", label: "Ödemeler sayfası", def: "" },
  { id: "go:/gelir-gider", label: "Gelir ve giderler sayfası", def: "" },
  { id: "go:/raporlar", label: "Raporlar sayfası", def: "" },
  { id: "go:/sms", label: "SMS geçmişi sayfası", def: "" },
  { id: "go:/ayarlar", label: "Ayarlar sayfası", def: "" },
  { id: "go:/yedekleme", label: "Veri yedekleme sayfası", def: "" },
];
const KEY = "otoservis:shortcuts";
const EVT = "anatek-shortcuts";
const MODS = new Set(["ControlLeft", "ControlRight", "AltLeft", "AltRight", "ShiftLeft", "ShiftRight", "MetaLeft", "MetaRight", "AltGraph"]);
const RESERVED = new Set(["Ctrl+C", "Ctrl+V", "Ctrl+X", "Ctrl+A", "Ctrl+Z", "Ctrl+Y", "Ctrl+W", "Ctrl+Q", "Ctrl+R", "Alt+F4", "F12", "F11"]);

type Ev = Pick<KeyboardEvent, "code" | "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

function keyName(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1[0-2])$/.test(code)) return code;
  return null;
}
/** Basılan tuşlardan "Ctrl+G" gibi bir yazı üretir. Yalnızca düzenleyici tuşlara basıldıysa null. */
export function comboFromEvent(e: Ev): string | null {
  if (MODS.has(e.code)) return null;
  const k = keyName(e.code);
  if (!k) return "?" + e.code;
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  parts.push(k);
  return parts.join("+");
}
export function validateCombo(combo: string | null): { ok: boolean; message: string } {
  if (combo === null) return { ok: false, message: "Tek başına Ctrl, Alt veya Shift olmaz — yanına bir tuş daha basın (örn. Ctrl+G)." };
  if (combo.startsWith("?")) return { ok: false, message: "Bu tuş kısayol için kullanılamaz. Harf, rakam veya F1–F12 deneyin." };
  const parts = combo.split("+");
  const key = parts[parts.length - 1]!;
  const mods = parts.slice(0, -1);
  if (RESERVED.has(combo)) return { ok: false, message: `${combo} Windows/uygulama için ayrılmış, başka bir kısayol seçin.` };
  if (mods.includes("Ctrl") && mods.includes("Alt")) return { ok: false, message: "Ctrl+Alt birlikte kullanılamaz (Türkçe klavyede AltGr ile karışır)." };
  if (/^F\d+$/.test(key)) return { ok: true, message: "" };
  if (mods.length === 0 || (mods.length === 1 && mods[0] === "Shift")) return { ok: false, message: "Harf veya rakam tek başına olmaz; Ctrl veya Alt ile birlikte basın." };
  return { ok: true, message: "" };
}
export function getBindings(): Record<ActionId, string> {
  const out: Record<ActionId, string> = {};
  for (const a of ACTIONS) out[a.id] = a.def;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
    for (const [k, v] of Object.entries(raw)) if (k in out && typeof v === "string") out[k] = v;
  } catch { /* bozuk kayıt: varsayılanlar */ }
  return out;
}
function save(b: Record<ActionId, string>) {
  const diff: Record<string, string> = {};
  for (const a of ACTIONS) if (b[a.id] !== a.def) diff[a.id] = b[a.id] ?? "";
  try { localStorage.setItem(KEY, JSON.stringify(diff)); } catch { /* dolu */ }
  window.dispatchEvent(new Event(EVT));
}
export const SHORTCUT_EVENT = EVT;
export function actionLabel(id: ActionId) { return ACTIONS.find((a) => a.id === id)?.label ?? id; }
export function conflictOf(combo: string, except?: ActionId): ActionId | null {
  const b = getBindings();
  return ACTIONS.find((a) => a.id !== except && b[a.id] === combo)?.id ?? null;
}
/** Kısayolu atar; aynı kısayol başka işlemdeyse ondan alınır (döner: alınan işlem). */
export function assignBinding(id: ActionId, combo: string): { moved: ActionId | null } {
  const v = validateCombo(combo);
  if (!v.ok) throw new Error(v.message);
  const b = getBindings();
  const moved = conflictOf(combo, id);
  if (moved) b[moved] = "";
  b[id] = combo;
  save(b);
  return { moved };
}
export function removeBinding(id: ActionId) { const b = getBindings(); b[id] = ""; save(b); }
export function resetAction(id: ActionId) {
  const b = getBindings(); const def = ACTIONS.find((a) => a.id === id)?.def ?? "";
  const other = def ? conflictOf(def, id) : null;
  if (other) b[other] = "";
  b[id] = def; save(b);
}
export function resetAll() { try { localStorage.removeItem(KEY); } catch { /* */ } window.dispatchEvent(new Event(EVT)); }
export function isDefault(id: ActionId) { return getBindings()[id] === (ACTIONS.find((a) => a.id === id)?.def ?? ""); }
export function shortcutLabel(id: ActionId): string { return getBindings()[id] ?? ""; }
export function actionForEvent(e: Ev): ActionId | null {
  const c = comboFromEvent(e);
  if (!c || c.startsWith("?")) return null;
  const b = getBindings();
  return ACTIONS.find((a) => b[a.id] === c)?.id ?? null;
}
export function isShortcut(e: Ev, id: ActionId): boolean {
  const b = getBindings()[id];
  return !!b && comboFromEvent(e) === b;
}
