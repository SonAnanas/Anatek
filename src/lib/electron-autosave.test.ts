// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { createAutoSave, verifyBackupText, KEEP } = require("../../electron/autosave.cjs");

let root: string, dir: string, logDir: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "anatek-auto-")); dir = path.join(root, "AutoSave"); logDir = path.join(root, "Logs"); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/** Gerçek yedek biçiminde (backup.ts ile aynı alanlar) örnek dosya metni. */
function backupText(tag = "x") {
  const payload = JSON.stringify({ tables: { customers: [{ id: tag }] }, photoData: {} });
  return JSON.stringify({ format: "otoservis-backup", schemaVersion: 2, appVersion: "1.2.7", createdAt: new Date().toISOString(), counts: {}, sha256: crypto.createHash("sha256").update(payload, "utf8").digest("hex"), encrypted: false, payload });
}
const at = (min: number) => () => new Date(2026, 10, 22, 17, min);   // 22.11.2026 17:<min>
const make = (min: number, extra: Record<string, unknown> = {}) => createAutoSave({ dir, logDir, now: at(min), ...extra });
const files = () => fs.readdirSync(dir).sort();

describe("otomatik yedek dosyası yazma", () => {
  it("geçerli dosya oluşturur: tarih-saatli ad, geçici dosya kalmaz, doğrulanabilir", () => {
    const r = make(45).write(backupText());
    expect(r.name).toBe("Anatek_AutoSave_2026-11-22_17-45.backup");
    expect(files()).toEqual([r.name]);
    expect(verifyBackupText(fs.readFileSync(path.join(dir, r.name), "utf8")).ok).toBe(true);
    expect(make(45).list()).toMatchObject([{ name: r.name, ok: true }]);
    expect(fs.readFileSync(path.join(logDir, "autosave.log"), "utf8")).toContain("BAŞARILI");
  });
  it("son üç yedek: dördüncüde en eskisi silinir; silme YENİ DOSYA hazır olduktan sonra olur", () => {
    for (const m of [10, 20, 30]) make(m).write(backupText(String(m)));
    expect(files()).toHaveLength(KEEP);
    const order: string[] = [];
    const spy = { ...fs, unlinkSync: (p: string) => { order.push(fs.existsSync(path.join(dir, "Anatek_AutoSave_2026-11-22_17-40.backup")) ? "yeni-var" : "yeni-yok"); fs.unlinkSync(p); } };
    const r = make(40, { fsx: spy }).write(backupText("40"));
    expect(r.removed).toEqual(["Anatek_AutoSave_2026-11-22_17-10.backup"]);
    expect(order).toEqual(["yeni-var"]);
    expect(files()).toEqual(["Anatek_AutoSave_2026-11-22_17-20.backup", "Anatek_AutoSave_2026-11-22_17-30.backup", "Anatek_AutoSave_2026-11-22_17-40.backup"]);
  });
  it("aynı dakikada ikinci yedek ayrı ad alır (üzerine yazmaz)", () => {
    const a = make(45).write(backupText("a")), b = make(45).write(backupText("b"));
    expect(a.name).not.toBe(b.name);
    expect(files()).toHaveLength(2);
  });
  it("yazılan dosya bozuk çıkarsa (doğrulama tutmaz) reddedilir; eski yedekler ve klasör temiz kalır", () => {
    for (const m of [10, 20, 30]) make(m).write(backupText(String(m)));
    const before = files();
    const corruptRead = { ...fs, readFileSync: ((p: string, e: string) => String(fs.readFileSync(p, e as BufferEncoding)).slice(0, -5)) as typeof fs.readFileSync };
    expect(() => make(40, { fsx: corruptRead }).write(backupText("40"))).toThrow(/doğrulanamadı/);
    expect(files()).toEqual(before);                       // eski üç yedek duruyor, .part kalmadı
  });
  it("disk dolarsa (yazma sırasında) anlaşılır hata verir, eski yedekler korunur", () => {
    make(10).write(backupText("10"));
    const full = { ...fs, writeSync: () => { throw Object.assign(new Error("x"), { code: "ENOSPC" }); } } as unknown as typeof fs;
    expect(() => make(20, { fsx: full }).write(backupText("20"))).toThrow(expect.objectContaining({ code: "DISK" }));
    expect(files()).toEqual(["Anatek_AutoSave_2026-11-22_17-10.backup"]);
  });
  it("yetersiz disk alanı baştan anlaşılır; hiçbir dosya oluşmaz", () => {
    expect(() => make(10, { statfs: () => ({ bavail: 5, bsize: 1024 }) }).write(backupText())).toThrow(expect.objectContaining({ code: "DISK" }));
    expect(fs.existsSync(dir) ? files() : []).toEqual([]);
  });
  it("klasör silinmişse yeniden oluşturulur; erişilemiyorsa anlaşılır hata", () => {
    make(10).write(backupText("10"));
    fs.rmSync(dir, { recursive: true, force: true });                      // kullanıcı klasörü sildi
    expect(make(20).write(backupText("20")).name).toContain("17-20");
    const denied = { ...fs, mkdirSync: () => { throw Object.assign(new Error("x"), { code: "EACCES" }); } } as unknown as typeof fs;
    expect(() => make(30, { fsx: denied }).write(backupText())).toThrow(expect.objectContaining({ code: "FOLDER" }));
  });
  it("kullanıcı bir yedeği elle silerse kalanlar sayılır, hiçbir şey bozulmaz", () => {
    for (const m of [10, 20, 30]) make(m).write(backupText(String(m)));
    fs.unlinkSync(path.join(dir, "Anatek_AutoSave_2026-11-22_17-20.backup"));
    const r = make(40).write(backupText("40"));
    expect(r.removed).toEqual([]);                                          // 2 + 1 yeni = 3, silme yok
    expect(files()).toHaveLength(3);
  });
  it("bozuk dosya başarılı yedek sayılmaz ve silinmez; sınır geçerli dosyalar üzerinden işler", () => {
    for (const m of [10, 20, 30]) make(m).write(backupText(String(m)));
    fs.writeFileSync(path.join(dir, "Anatek_AutoSave_2026-11-22_17-05.backup"), "bozuk içerik");
    expect(make(40).list().find((f: { name: string }) => f.name.includes("17-05"))).toMatchObject({ ok: false });
    const r = make(40).write(backupText("40"));
    expect(r.removed).toEqual(["Anatek_AutoSave_2026-11-22_17-10.backup"]);
    expect(files()).toContain("Anatek_AutoSave_2026-11-22_17-05.backup");   // bozuk olan kullanıcıya bırakıldı
  });
  it("yarım kalmış (.part) dosya başarılı yedek olarak görünmez; açılışta temizlenir", () => {
    make(10).write(backupText("10"));
    fs.writeFileSync(path.join(dir, "Anatek_AutoSave_2026-11-22_17-20.backup.part"), "yarım");
    const a = make(30);
    expect(a.list().map((f: { name: string }) => f.name)).toEqual(["Anatek_AutoSave_2026-11-22_17-10.backup"]);
    expect(a.cleanup()).toBe(1);
    expect(files()).toEqual(["Anatek_AutoSave_2026-11-22_17-10.backup"]);
  });
  it("yalnızca kendi klasöründeki, geçerli adlı dosyalara dokunur (güncelleme yedeği ve yol kaçışı güvende)", () => {
    const upd = path.join(root, "son-guncelleme-oncesi"); fs.mkdirSync(upd); fs.writeFileSync(path.join(upd, "Anatek_AutoSave_2026-11-22_17-01.backup"), "güncelleme yedeği");
    for (const m of [10, 20, 30, 40]) make(m).write(backupText(String(m)));
    expect(fs.readFileSync(path.join(upd, "Anatek_AutoSave_2026-11-22_17-01.backup"), "utf8")).toBe("güncelleme yedeği");
    const a = make(50);
    expect(() => a.remove("../Logs/autosave.log")).toThrow(expect.objectContaining({ code: "NAME" }));
    expect(() => a.readText("..\\..\\x.backup")).toThrow(expect.objectContaining({ code: "NAME" }));
    expect(() => a.remove("baska.backup")).toThrow(expect.objectContaining({ code: "NAME" }));
    expect(fs.existsSync(path.join(logDir, "autosave.log"))).toBe(true);
  });
  it("içerik doğrulaması: geçersiz/bozuk metin reddedilir, şifreli yedek yapısal olarak kabul edilir", () => {
    expect(verifyBackupText("{").ok).toBe(false);
    expect(verifyBackupText(JSON.stringify({ format: "baska" })).ok).toBe(false);
    expect(verifyBackupText(backupText().replace("sha256", "x")).ok).toBe(false);
    const tampered = JSON.parse(backupText()); tampered.payload += " ";
    expect(verifyBackupText(JSON.stringify(tampered)).ok).toBe(false);
    expect(verifyBackupText(JSON.stringify({ format: "otoservis-backup", payload: "abc", sha256: "x", encrypted: true })).ok).toBe(true);
    expect(() => make(10).write("")).toThrow(expect.objectContaining({ code: "SIZE" }));
  });
});
