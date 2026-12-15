// Bulut yedek: yerel yedekten sonra, kullanıcının seçtiği senkron klasörüne (varsayılan: ŞİFRELİ) bir kopya yazar.
import { readAllTables, repo } from "./repository";
import { createBackup } from "./backup";
import { activity } from "./activity";

export const CLOUD_KEY = "otoservis:cloudbackup";
export const KEEP_OPTIONS = [3, 5, 7, 14, 30] as const;
export type CloudSettings = { enabled: boolean; encrypt: boolean; keep: number };
export type CloudState = { lastAttemptAt?: string | undefined; lastSuccessAt?: string | undefined; lastError?: string | undefined; lastFile?: string | undefined };
export const DEFAULT_CLOUD: CloudSettings = { enabled: true, encrypt: true, keep: 7 };
export const CLOUD_PW = "cloudpw";
type Stored = { settings?: Partial<CloudSettings>; state?: CloudState };
const load = (): Stored => { try { return (JSON.parse(localStorage.getItem(CLOUD_KEY) ?? "{}") as Stored) ?? {}; } catch { return {}; } };
const save = (s: Stored) => { try { localStorage.setItem(CLOUD_KEY, JSON.stringify(s)); } catch { /* dolu */ } if (typeof window !== "undefined") window.dispatchEvent(new Event("anatek-cloudbackup")); };
export function getCloudSettings(): CloudSettings {
  const s = load().settings ?? {};
  return {
    enabled: typeof s.enabled === "boolean" ? s.enabled : DEFAULT_CLOUD.enabled,
    encrypt: typeof s.encrypt === "boolean" ? s.encrypt : DEFAULT_CLOUD.encrypt,
    keep: (KEEP_OPTIONS as readonly number[]).includes(s.keep as number) ? (s.keep as number) : DEFAULT_CLOUD.keep,
  };
}
export function setCloudSettings(p: Partial<CloudSettings>) { save({ ...load(), settings: { ...getCloudSettings(), ...p } }); }
export const getCloudState = (): CloudState => load().state ?? {};
export function setCloudState(p: Partial<CloudState>) { const l = load(); save({ ...l, state: { ...l.state, ...p } }); }

export type CloudResult = { status: "ok" | "failed" | "skipped"; reason?: string; message?: string; name?: string };
export type CloudDeps = {
  supported: () => boolean; folder: () => Promise<string | null>; password: () => Promise<string | null>;
  create: (pw: string) => Promise<string>; write: (text: string, keep: number) => Promise<{ ok: true; name: string } | { ok: false; message: string }>;
  hasData: () => boolean; busy: () => boolean; now: () => Date;
};
const real = (): CloudDeps => ({
  supported: () => typeof window !== "undefined" && !!window.masaustu?.cloud,
  folder: async () => (await window.masaustu!.cloud!.getConfig()).folder ?? null,
  password: async () => { const r = await window.masaustu!.secrets?.get(CLOUD_PW); return r?.ok && r.value ? r.value : null; },
  create: (pw) => createBackup(pw, readAllTables()),
  write: async (t, k) => { const r = await window.masaustu!.cloud!.write(t, k); return r.ok && r.result ? { ok: true, name: r.result.name } : { ok: false, message: r.message ?? "Bulut yedeği yazılamadı." }; },
  hasData: () => (["customers", "vehicles", "workOrders", "payments", "expenses"] as const).some((t) => repo[t].list({ includeArchived: true }).length > 0),
  busy: () => activity.restoring || activity.updating,
  now: () => new Date(),
});
let running = false;
export async function runCloudBackup(opts: { force?: boolean } = {}, deps: CloudDeps = real()): Promise<CloudResult> {
  if (!deps.supported()) return { status: "skipped", reason: "unsupported" };
  if (running) return { status: "skipped", reason: "running" };
  const s = getCloudSettings();
  if (!opts.force && !s.enabled) return { status: "skipped", reason: "disabled" };
  if (deps.busy()) return { status: "skipped", reason: "busy" };
  running = true;
  try {
    const fail = (message: string): CloudResult => { setCloudState({ lastAttemptAt: deps.now().toISOString(), lastError: message }); return { status: "failed", message }; };
    if (!(await deps.folder())) return opts.force ? fail("Önce bir bulut klasörü seçin.") : { status: "skipped", reason: "no-folder" };
    if (!deps.hasData()) return { status: "skipped", reason: "no-data" };
    let pw = "";
    if (s.encrypt) {
      pw = (await deps.password()) ?? "";
      if (!pw) return fail("Bulut yedeği şifreli yazılacak ama parola belirlenmemiş. Parolayı belirleyin veya şifrelemeyi kapatın.");
    }
    try {
      const r = await deps.write(await deps.create(pw), s.keep);
      if (!r.ok) return fail(r.message);
      setCloudState({ lastAttemptAt: deps.now().toISOString(), lastSuccessAt: deps.now().toISOString(), lastFile: r.name, lastError: undefined });
      return { status: "ok", name: r.name };
    } catch (e) { return fail(e instanceof Error ? e.message : "Bulut yedeği oluşturulamadı."); }
  } finally { running = false; }
}
