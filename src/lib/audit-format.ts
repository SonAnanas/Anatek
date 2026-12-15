import type { AuditLog } from "./types";

/** Geçmiş kaydını sade Türkçe cümlelere çevirir. Değerler "eski → yeni" ise okunaklı gösterilir. */
export type Lookups = { name?: (field: string, id: string) => string | undefined };
export type AuditView = { when: string; title: string; lines: string[] };

const LABELS: Record<string, string> = {
  statusId: "Durum", employeeId: "Çalışan", customerId: "Müşteri", vehicleId: "Araç", enteredAt: "Giriş tarihi", expectedAt: "Tahmini teslim",
  completedAt: "Tamamlanma tarihi", description: "Açıklama", firstName: "Ad", lastName: "Soyad", phone: "Telefon", phone2: "İkinci telefon",
  address: "Adres", note: "Not", plate: "Plaka", brand: "Marka", model: "Model", year: "Yıl", type: "Tür", vin: "Şasi no", engineNo: "Motor no",
  name: "Ad", role: "Görev", label: "Ad", method: "Ödeme yöntemi", status: "Durum", kind: "Tür", amount: "Tutar", money: "Tutar", paidAt: "Ödeme tarihi",
  orderNo: "Servis no", currency: "Para birimi", title: "Başlık", category: "Kategori", date: "Tarih", body: "Metin", text: "Metin",
};
const NOISE = new Set(["updatedAt", "createdAt", "archived", "archivedAt"]);
const ENUM: Record<string, string> = {
  cash: "Nakit", debit_card: "Banka kartı", credit_card: "Kredi kartı", transfer: "Havale/EFT", other: "Diğer",
  active: "Aktif", cancelled: "İptal", refunded: "İade", part: "Parça", labor: "İşçilik",
};
const ID_FIELDS = new Set(["statusId", "employeeId", "customerId", "vehicleId"]);
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** `a: eski → yeni; b: ...` yazısını, tırnak içindeki ; ve : işaretlerine bakmadan böler. */
export function parseDiffs(text: string): { key: string; from: string; to: string }[] | null {
  const out: { key: string; from: string; to: string }[] = [];
  let i = 0;
  const readVal = (): string => {
    let j = i, inStr = false, depth = 0;
    for (; j < text.length; j++) {
      const c = text[j]!;
      if (inStr) { if (c === "\\") j++; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === "{" || c === "[") depth++;
      else if (c === "}" || c === "]") depth--;
      else if (depth === 0 && (text.startsWith(" → ", j) || text.startsWith("; ", j))) break;
    }
    const v = text.slice(i, j); i = j; return v;
  };
  while (i < text.length) {
    const m = /^([A-Za-z][A-Za-z0-9_]*): /.exec(text.slice(i));
    if (!m) return null;
    const key = m[1]!; i += m[0].length;
    const from = readVal();
    if (!text.startsWith(" → ", i)) return null;
    i += 3;
    const to = readVal();
    out.push({ key, from, to });
    if (i < text.length) { if (text.startsWith("; ", i)) i += 2; else return null; }
  }
  return out.length ? out : null;
}

function raw(v: string): unknown { if (v === "—") return null; try { return JSON.parse(v); } catch { return v; } }
function fmtDate(s: string): string { const d = new Date(s); return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString("tr-TR") + (/T00:00(:00(\.0+)?)?(Z|$)/.test(s) ? "" : " " + d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })); }
function show(key: string, v: unknown, lk?: Lookups): string {
  if (v === null || v === undefined || v === "") return "(boş)";
  if (typeof v === "string") {
    if (ID_FIELDS.has(key)) return lk?.name?.(key, v) ?? "(silinmiş kayıt)";
    if (ISO.test(v)) return fmtDate(v);
    return ENUM[v] ?? v;
  }
  if (typeof v === "object" && v && "amount" in v && "currency" in (v as object)) {
    const m = v as { amount: number; currency: string };
    return `${(m.amount / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2 })} ${m.currency === "TRY" ? "₺" : m.currency}`;
  }
  if (typeof v === "boolean") return v ? "Evet" : "Hayır";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}
const BASE: Record<AuditLog["action"], string> = { create: "Kayıt oluşturuldu", update: "Güncellendi", archive: "Arşivlendi", restore: "Arşivden geri alındı", delete: "Silindi" };

export function describeAudit(a: Pick<AuditLog, "action" | "details" | "createdAt">, lk?: Lookups): AuditView {
  const when = new Date(a.createdAt).toLocaleString("tr-TR");
  let title = BASE[a.action] ?? "Değiştirildi";
  const lines: string[] = [];
  if (a.details) {
    const diffs = a.action === "update" ? parseDiffs(a.details) : null;
    if (diffs) {
      for (const d of diffs) {
        if (NOISE.has(d.key)) continue;
        const f = show(d.key, raw(d.from), lk), t = show(d.key, raw(d.to), lk);
        if (d.key === "statusId") { title = `Durum değişti: ${f} → ${t}`; continue; }
        lines.push(`${LABELS[d.key] ?? d.key}: ${f} → ${t}`);
      }
      if (title === "Güncellendi" && lines.length === 0) title = "Güncellendi";
    } else lines.push(a.details);
  }
  return { when, title, lines };
}
