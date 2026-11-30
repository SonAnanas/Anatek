import { beforeEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  DEFAULT_AUTO, FREQUENCY_LABEL, getAutoSettings, getAutoState, isDue, nextDueAt, parseTime, runAutoBackup, setAutoSettings, setAutoState, waitForAutoBackupIdle,
  type AutoSettings, type Deps,
} from "./autobackup";
import { backupMeta, daysSinceBackup, ensureServiceDefaults, readAllTables, repo } from "./repository";
import { createBackup, prepareRestore, applyRestore } from "./backup";

const require = createRequire(import.meta.url);
const { createAutoSave } = require("../../electron/autosave.cjs");
beforeEach(() => localStorage.clear());

const S = (o: Partial<AutoSettings> = {}): AutoSettings => ({ ...DEFAULT_AUTO, ...o });
const d = (y: number, m: number, day: number, h = 0, min = 0) => new Date(y, m - 1, day, h, min);
const iso = (x: Date) => x.toISOString();

describe("ayarlar", () => {
  it("varsayılanlar: açık, her gün, 17:45; değişiklikler kalıcı ve doğrulanır", () => {
    expect(getAutoSettings()).toEqual({ enabled: true, frequency: "daily", time: "17:45" });
    setAutoSettings({ frequency: "weekly", time: "09:30", enabled: false });
    expect(getAutoSettings()).toEqual({ enabled: false, frequency: "weekly", time: "09:30" });  // uygulama yeniden açılınca (depodan okunur) korunur
    expect(() => setAutoSettings({ time: "25:99" })).toThrow(/Saat geçersiz/);
    expect(() => setAutoSettings({ frequency: "yillik" as never })).toThrow(/Sıklık/);
    expect(getAutoSettings().time).toBe("09:30");
    expect(parseTime("00:00")).toEqual({ h: 0, m: 0 });
    expect(parseTime("7:5")).toBeNull();
    expect(Object.values(FREQUENCY_LABEL)).toEqual(["Her gün", "Her hafta", "Her ay", "Her 3 ayda bir"]);
  });
  it("bozuk saklanmış ayar varsayılana döner", () => {
    localStorage.setItem("otoservis:autobackup", JSON.stringify({ settings: { time: "xx", frequency: "?", enabled: "evet" } }));
    expect(getAutoSettings()).toEqual(DEFAULT_AUTO);
  });
});

describe("zamanlama", () => {
  const last = iso(d(2026, 1, 31, 17, 45));
  it("günlük / haftalık / aylık / 3 aylık sonraki zaman (ay sonu taşmaz)", () => {
    expect(nextDueAt(last, S({ frequency: "daily" }), d(2026, 2, 1))).toEqual(d(2026, 2, 1, 17, 45));
    expect(nextDueAt(last, S({ frequency: "weekly" }), d(2026, 2, 1))).toEqual(d(2026, 2, 7, 17, 45));
    expect(nextDueAt(last, S({ frequency: "monthly" }), d(2026, 2, 1))).toEqual(d(2026, 2, 28, 17, 45));
    expect(nextDueAt(last, S({ frequency: "quarterly" }), d(2026, 2, 1))).toEqual(d(2026, 4, 30, 17, 45));
    expect(nextDueAt(last, S({ frequency: "daily", time: "08:05" }), d(2026, 2, 1))).toEqual(d(2026, 2, 1, 8, 5));
  });
  it("zamanı gelmeden almaz, gelince alır; kapalıyken hiç almaz", () => {
    const st = { lastSuccessAt: last };
    expect(isDue(d(2026, 2, 1, 17, 44), st, S())).toBe(false);
    expect(isDue(d(2026, 2, 1, 17, 45), st, S())).toBe(true);
    expect(isDue(d(2026, 3, 1), st, S({ enabled: false }))).toBe(false);
    expect(isDue(d(2026, 2, 1), {}, S())).toBe(true);                       // hiç yedek yok: hemen
  });
  it("uygulama günlerce kapalıydıysa geciken yedek TEK kez alınır, art arda alınmaz", () => {
    const st = { lastSuccessAt: last };
    const reopened = d(2026, 2, 6, 10, 0);                                   // 5 gün sonra açıldı
    expect(isDue(reopened, st, S())).toBe(true);
    const after = { lastSuccessAt: iso(reopened) };                          // tek yedek alındı
    expect(isDue(d(2026, 2, 6, 10, 1), after, S())).toBe(false);
    expect(isDue(d(2026, 2, 6, 17, 44), after, S())).toBe(false);
    expect(nextDueAt(after.lastSuccessAt, S(), reopened)).toEqual(d(2026, 2, 7, 17, 45));
  });
  it("başarısız denemeden sonra 30 dk beklenir; yarıda kalan (hata kaydı yok) deneme beklemeden yeniden denenir", () => {
    const t = d(2026, 2, 1, 18, 0);
    const failed = { lastSuccessAt: last, lastAttemptAt: iso(t), lastError: "Disk alanı yetersiz" };
    expect(isDue(d(2026, 2, 1, 18, 29), failed, S())).toBe(false);
    expect(isDue(d(2026, 2, 1, 18, 30), failed, S())).toBe(true);
    expect(isDue(d(2026, 2, 1, 18, 1), { lastSuccessAt: last, lastAttemptAt: iso(t) }, S())).toBe(true);
  });
});

describe("yürütücü", () => {
  const fake = (o: Partial<Deps> = {}, writes: string[] = []): Deps => ({
    now: () => d(2026, 2, 1, 17, 50), supported: () => true, createBackup: async () => "YEDEK-METNİ",
    write: async (t) => { writes.push(t); return { ok: true, name: `Anatek_AutoSave_${writes.length}.backup` }; },
    hasData: () => true, busyReason: () => null, ...o,
  });
  const seed = () => setAutoState({ lastSuccessAt: iso(d(2026, 1, 31, 17, 45)) });

  it("zamanı gelince yedek alır, durumu kaydeder; hemen ardından tekrar almaz", async () => {
    seed(); const w: string[] = [];
    expect(await runAutoBackup({}, fake({}, w))).toMatchObject({ status: "ok", name: "Anatek_AutoSave_1.backup" });
    expect(getAutoState()).toMatchObject({ lastFile: "Anatek_AutoSave_1.backup" });
    expect(getAutoState().lastError).toBeUndefined();
    expect(await runAutoBackup({}, fake({}, w))).toMatchObject({ status: "skipped", reason: "not-due" });
    expect(w).toEqual(["YEDEK-METNİ"]);
  });
  it("aynı anda iki istek: yalnızca biri çalışır", async () => {
    seed(); const w: string[] = []; let release!: () => void;
    const slow = fake({ write: (t) => new Promise((res) => { w.push(t); release = () => res({ ok: true, name: "a.backup" }); }) });
    const a = runAutoBackup({}, slow), b = await runAutoBackup({ force: true }, slow);
    expect(b).toMatchObject({ status: "skipped", reason: "running" });
    await Promise.resolve(); release();
    expect((await a).status).toBe("ok");
    expect(w).toHaveLength(1);
  });
  it("hata: durum kaydedilir, başarı zamanı değişmez, hata anlaşılır; 30 dk içinde yeniden denenmez", async () => {
    seed(); const before = getAutoState().lastSuccessAt;
    const bad = fake({ write: async () => ({ ok: false, message: "Disk alanı yetersiz." }) });
    expect(await runAutoBackup({}, bad)).toMatchObject({ status: "failed", message: "Disk alanı yetersiz." });
    expect(getAutoState()).toMatchObject({ lastError: "Disk alanı yetersiz.", lastSuccessAt: before });
    expect(await runAutoBackup({}, fake({}, []))).toMatchObject({ status: "skipped", reason: "not-due" });
    const thrown = fake({ createBackup: async () => { throw new Error("bellek yetmedi"); } });
    setAutoState({ lastAttemptAt: undefined, lastError: undefined });
    expect(await runAutoBackup({}, thrown)).toMatchObject({ status: "failed", message: "bellek yetmedi" });
  });
  it("geri yükleme veya güncelleme sürerken, kayıt yokken, desteklenmeyen ortamda yedek almaz", async () => {
    seed(); const w: string[] = [];
    expect(await runAutoBackup({}, fake({ busyReason: () => "busy-restore" }, w))).toMatchObject({ reason: "busy-restore" });
    expect(await runAutoBackup({}, fake({ busyReason: () => "busy-update" }, w))).toMatchObject({ reason: "busy-update" });
    expect(await runAutoBackup({}, fake({ hasData: () => false }, w))).toMatchObject({ reason: "no-data" });
    expect(await runAutoBackup({}, fake({ supported: () => false }, w))).toMatchObject({ reason: "unsupported" });
    expect(w).toEqual([]);
    expect(getAutoState().lastAttemptAt).toBeUndefined();
  });
  it("yarıda kalan önceki oturum işaretini temizler ve yedeği alır; force zamanı beklemez", async () => {
    seed(); setAutoState({ inProgressSince: iso(d(2026, 2, 1, 17, 46)), lastAttemptAt: iso(d(2026, 2, 1, 17, 46)) });
    expect((await runAutoBackup({}, fake())).status).toBe("ok");
    expect(getAutoState().inProgressSince).toBeUndefined();
    expect((await runAutoBackup({ force: true }, fake())).status).toBe("ok");
  });
  it("kapalıyken almaz; güncelleme için devam eden yedeği bekleme yardımcısı hemen döner (boşta)", async () => {
    setAutoSettings({ enabled: false });
    expect(await runAutoBackup({}, fake())).toMatchObject({ reason: "disabled" });
    expect(await waitForAutoBackupIdle(500)).toBe(true);
  });
});

describe("uçtan uca: gerçek yedek → otomatik klasör → geri yükleme; yedek uyarısı", () => {
  it("üretilen yedek dosyası doğrulanır, son üç sınırı işler, geri yüklenebilir", async () => {
    ensureServiceDefaults();
    const c = repo.customers.create({ firstName: "Ali", lastName: "Kaya", phone: "0532 111 22 33" });
    repo.vehicles.create({ customerId: c.id, plate: "34ABC123", brand: "Fiat", model: "Egea", type: "Otomobil" });
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "anatek-e2e-"));
    try {
      const mk = (min: number) => createAutoSave({ dir: path.join(root, "AutoSave"), logDir: path.join(root, "Logs"), now: () => new Date(2026, 10, 22, 17, min) });
      const names: string[] = [];
      for (const m of [10, 20, 30, 40]) names.push(mk(m).write(await createBackup("", readAllTables())).name);
      const left = mk(50).list().map((f: { name: string }) => f.name);
      expect(left).toEqual([names[3], names[2], names[1]]);                  // dördüncüde en eskisi gitti
      const text = mk(50).readText(names[3]!);
      const prepared = await prepareRestore(text);                           // mevcut geri yükleme hattıyla açılır
      expect(prepared.backupCounts.customers).toBe(1);
      repo.customers.update(c.id, { firstName: "Değişti" });
      await applyRestore(prepared.data);
      expect(repo.customers.get(c.id)?.firstName).toBe("Ali");               // yedekten geri yükleme çalıştı
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
  it("yedek uyarısı: otomatik yedek de sayılır (en yeni olan)", () => {
    expect(daysSinceBackup()).toBeNull();
    backupMeta.setLastBackupAt(new Date(Date.now() - 20 * 86_400_000).toISOString());
    expect(daysSinceBackup()).toBe(20);
    setAutoState({ lastSuccessAt: new Date(Date.now() - 2 * 86_400_000).toISOString() });
    expect(daysSinceBackup()).toBe(2);
  });
});
