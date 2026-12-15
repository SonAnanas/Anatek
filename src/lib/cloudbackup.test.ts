// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { createRequire } from "module";
import fs from "fs"; import os from "os"; import path from "path";
import { getCloudSettings, runCloudBackup, setCloudSettings, type CloudDeps } from "./cloudbackup";
import { createBackup, decryptAndVerify, parseBackupFile } from "./backup";
const { createAutoSave } = createRequire(import.meta.url)("../../electron/autosave.cjs");
const { createSecretStore } = createRequire(import.meta.url)("../../electron/secrets.cjs");

const store: Record<string, string> = {};
(globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } };
(globalThis as unknown as { window: unknown }).window = { dispatchEvent: () => true, addEventListener: () => undefined };
const data = { customers: [{ id: "c1" }], settings: [] } as never;

describe("bulut yedek", () => {
  beforeEach(() => { for (const k of Object.keys(store)) delete store[k]; });
  it("varsayılanlar: açık, şifreli, 7", () => { expect(getCloudSettings()).toEqual({ enabled: true, encrypt: true, keep: 7 }); });
  it("klasör yok / parola yok durumları dosya yazmaz", async () => {
    const calls: string[] = [];
    const deps = (o: Partial<CloudDeps>): CloudDeps => ({ supported: () => true, folder: async () => "/x", password: async () => null, create: async () => "T", write: async (t) => { calls.push(t); return { ok: true, name: "n" }; }, hasData: () => true, busy: () => false, now: () => new Date(), ...o });
    expect((await runCloudBackup({}, deps({ folder: async () => null }))).reason).toBe("no-folder");
    expect((await runCloudBackup({ force: true }, deps({ folder: async () => null }))).status).toBe("failed");
    expect((await runCloudBackup({ force: true }, deps({}))).message).toContain("parola");
    setCloudSettings({ enabled: false });
    expect((await runCloudBackup({}, deps({}))).reason).toBe("disabled");
    expect(calls).toEqual([]);
  });
  it("şifreli yedek klasöre yazılır, eskiler budanır, doğru parolayla açılır", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-"));
    const st = createAutoSave({ dir, logDir: path.join(dir, "log"), prefix: "Anatek_Bulut", keep: 2 });
    let t = 0;
    const st2 = createAutoSave({ dir, logDir: path.join(dir, "log"), prefix: "Anatek_Bulut", keep: 2, now: () => new Date(2026, 0, 1, 10, ++t) });
    for (let i = 0; i < 4; i++) st2.write(await createBackup("parola123", data));
    expect(st.list().length).toBe(2);
    const f = parseBackupFile(st.readText(st.list()[0].name));
    expect(f.encrypted).toBe(true);
    await expect(decryptAndVerify(f, "yanlis")).rejects.toThrow();
    expect(await decryptAndVerify(f, "parola123")).toContain("c1");
  });
  it("parola deposu: şifreleme yoksa reddeder, düz metin yazmaz", () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sec-")), "s.json");
    const off = createSecretStore({ file, safe: { isEncryptionAvailable: () => false } });
    expect(() => off.set("cloudpw", "gizli123")).toThrow();
    expect(fs.existsSync(file)).toBe(false);
    const on = createSecretStore({ file, safe: { isEncryptionAvailable: () => true, encryptString: (s: string) => Buffer.from(s.split("").reverse().join("")), decryptString: (b: Buffer) => b.toString().split("").reverse().join("") } });
    on.set("cloudpw", "gizli123");
    expect(fs.readFileSync(file, "utf8")).not.toContain("gizli123");
    expect(on.get("cloudpw")).toBe("gizli123");
    expect(() => on.set("Kötü Ad", "x")).toThrow();
  });
});
