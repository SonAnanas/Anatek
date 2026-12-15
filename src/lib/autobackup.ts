// Otomatik yedekleme: zamanlama + yürütücü (renderer). Veriyi mevcut createBackup() ile üretir; dosyayı YALNIZCA
// Electron ana süreci yazar/doğrular/budar (window.masaustu.autosave). Uygulama kapalıyken yedek alınamaz:
// zamanı geçmiş yedek bir sonraki açılışta TEK kez alınır.
import { addMonths, AUTO_STORAGE_KEY, readAllTables, repo } from "./repository";
import { createBackup } from "./backup";
import { activity } from "./activity";
import { runCloudBackup } from "./cloudbackup";

export type Frequency = "daily" | "weekly" | "monthly" | "quarterly";
export const FREQUENCIES: Frequency[] = ["daily", "weekly", "monthly", "quarterly"];
export const FREQUENCY_LABEL: Record<Frequency, string> = { daily: "Her gün", weekly: "Her hafta", monthly: "Her ay", quarterly: "Her 3 ayda bir" };
export type AutoSettings = { enabled: boolean; frequency: Frequency; time: string };
export type AutoState = { lastAttemptAt?: string | undefined; lastSuccessAt?: string | undefined; lastError?: string | undefined; lastFile?: string | undefined; inProgressSince?: string | undefined };
export const DEFAULT_AUTO: AutoSettings = { enabled: true, frequency: "daily", time: "17:45" };
const RETRY_AFTER_MS = 30 * 60_000;

type Stored = { settings?: Partial<AutoSettings>; state?: AutoState };
const load = (): Stored => { try { return (JSON.parse(localStorage.getItem(AUTO_STORAGE_KEY) ?? "{}") as Stored) ?? {}; } catch { return {}; } };
const save = (s: Stored) => {
  try { localStorage.setItem(AUTO_STORAGE_KEY, JSON.stringify(s)); } catch { /* saklanamazsa bir sonraki denemede yeniden hesaplanır */ }
  if (typeof window !== "undefined") window.dispatchEvent(new Event("anatek-autobackup"));
};

export function parseTime(t: string): { h: number; m: number } | null {
  const x = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(t);
  return x ? { h: Number(x[1]), m: Number(x[2]) } : null;
}
export function getAutoSettings(): AutoSettings {
  const s = load().settings ?? {};
  return {
    enabled: typeof s.enabled === "boolean" ? s.enabled : DEFAULT_AUTO.enabled,
    frequency: FREQUENCIES.includes(s.frequency as Frequency) ? (s.frequency as Frequency) : DEFAULT_AUTO.frequency,
    time: typeof s.time === "string" && parseTime(s.time) ? s.time : DEFAULT_AUTO.time,
  };
}
export function setAutoSettings(patch: Partial<AutoSettings>): AutoSettings {
  const next = { ...getAutoSettings(), ...patch };
  if (!parseTime(next.time)) throw new Error("Saat geçersiz (örnek: 17:45).");
  if (!FREQUENCIES.includes(next.frequency)) throw new Error("Sıklık geçersiz.");
  save({ ...load(), settings: next });
  return next;
}
export const getAutoState = (): AutoState => load().state ?? {};
export function setAutoState(patch: Partial<AutoState>) { const st = load(); save({ ...st, state: { ...st.state, ...patch } }); }

/** Bir sonraki yedek zamanı: son BAŞARILI yedeğin gününe aralık eklenir, ayarlı saate getirilir. Hiç yedek yoksa: şimdi. */
export function nextDueAt(lastSuccessAt: string | undefined, s: AutoSettings, now: Date): Date {
  if (!lastSuccessAt) return now;
  const t = parseTime(s.time) ?? { h: 17, m: 45 };
  const last = new Date(lastSuccessAt), base = new Date(last.getFullYear(), last.getMonth(), last.getDate());
  const next = s.frequency === "daily" ? new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1)
    : s.frequency === "weekly" ? new Date(base.getFullYear(), base.getMonth(), base.getDate() + 7)
    : addMonths(base, s.frequency === "monthly" ? 1 : 3);
  return new Date(next.getFullYear(), next.getMonth(), next.getDate(), t.h, t.m, 0, 0);
}
/** Yedek zamanı geldi mi? Başarısız denemeden sonra 30 dakika beklenir (disk dolu vb. durumda sürekli denemesin). */
export function isDue(now: Date, st: AutoState, s: AutoSettings): boolean {
  if (!s.enabled) return false;
  if (st.lastError && st.lastAttemptAt && (!st.lastSuccessAt || st.lastAttemptAt > st.lastSuccessAt) && now.getTime() - new Date(st.lastAttemptAt).getTime() < RETRY_AFTER_MS) return false;
  return now.getTime() >= nextDueAt(st.lastSuccessAt, s, now).getTime();
}

export type RunResult = { status: "ok" | "failed" | "skipped"; reason?: "unsupported" | "running" | "not-due" | "disabled" | "busy-restore" | "busy-update" | "no-data"; message?: string; name?: string };
export type Deps = {
  now: () => Date; supported: () => boolean; createBackup: () => Promise<string>;
  write: (text: string) => Promise<{ ok: true; name: string } | { ok: false; message: string }>;
  hasData: () => boolean; busyReason: () => "busy-restore" | "busy-update" | null;
};
const realDeps = (): Deps => ({
  now: () => new Date(),
  supported: () => typeof window !== "undefined" && !!window.masaustu?.autosave,
  createBackup: () => createBackup("", readAllTables()),
  write: async (text) => { const r = await window.masaustu!.autosave!.write(text); return r.ok ? { ok: true, name: r.name ?? "" } : { ok: false, message: r.message ?? "Yedek yazılamadı." }; },
  hasData: () => (["customers", "vehicles", "workOrders", "payments", "expenses"] as const).some((t) => repo[t].list({ includeArchived: true }).length > 0),
  busyReason: () => (activity.restoring ? "busy-restore" : activity.updating ? "busy-update" : null),
});

let running = false;
export const isAutoBackupRunning = () => running;

/** Zamanı geldiyse (veya force ile) tek bir otomatik yedek alır. Aynı anda ikinci çalıştırma, geri yükleme veya güncelleme sürerken, ve kayıt yokken atlanır. */
export async function runAutoBackup(opts: { force?: boolean } = {}, deps: Deps = realDeps()): Promise<RunResult> {
  if (!deps.supported()) return { status: "skipped", reason: "unsupported" };
  if (running) return { status: "skipped", reason: "running" };
  running = true;
  try {
    const now = deps.now(), s = getAutoSettings();
    if (getAutoState().inProgressSince) setAutoState({ inProgressSince: undefined }); // önceki oturumda yarıda kalmış (uygulama kapanmış): hata sayılmaz, yeniden denenir
    const st = getAutoState();
    if (!opts.force && !isDue(now, st, s)) return { status: "skipped", reason: s.enabled ? "not-due" : "disabled" };
    const busy = deps.busyReason();
    if (busy) return { status: "skipped", reason: busy };
    if (!deps.hasData()) return { status: "skipped", reason: "no-data" }; // boş veriyle yedek alıp eski sağlam yedekleri ezmeyelim
    setAutoState({ lastAttemptAt: now.toISOString(), inProgressSince: now.toISOString() });
    let r: Awaited<ReturnType<Deps["write"]>>;
    try { r = await deps.write(await deps.createBackup()); }
    catch (e) { r = { ok: false, message: e instanceof Error ? e.message : "Yedek oluşturulamadı." }; }
    if (r.ok) { setAutoState({ lastSuccessAt: deps.now().toISOString(), lastFile: r.name, lastError: undefined, inProgressSince: undefined }); void runCloudBackup().catch(() => undefined); return { status: "ok", name: r.name }; }
    setAutoState({ lastError: r.message, inProgressSince: undefined });
    return { status: "failed", message: r.message };
  } finally { running = false; }
}

/** Güncelleme başlamadan önce: devam eden otomatik yedeğin güvenle bitmesini bekler. */
export async function waitForAutoBackupIdle(timeoutMs = 120_000): Promise<boolean> {
  const t0 = Date.now();
  while (running && Date.now() - t0 < timeoutMs) await new Promise((r) => setTimeout(r, 200));
  return !running;
}

/** Windows uygulamasında dakikada bir zamanı kontrol eder; ilk kontrol açılıştan ~15 sn sonra (gecikmiş yedek burada alınır). */
export function startAutoBackupScheduler(): () => void {
  if (typeof window === "undefined" || !window.masaustu?.autosave) return () => {};
  let stopped = false;
  const tick = () => { if (!stopped) void runAutoBackup(); };
  const first = setTimeout(tick, 15_000), iv = setInterval(tick, 60_000);
  return () => { stopped = true; clearTimeout(first); clearInterval(iv); };
}
