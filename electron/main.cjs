// Windows masaustu kabugu: uygulamayi yerel dosyalardan, internetsiz calistirir.
const { app, BrowserWindow, protocol, net, ipcMain, dialog, shell, safeStorage } = require("electron");
const path = require("path");
const fs = require("fs");
const { pathToFileURL } = require("url");
const { migrateLegacyData } = require("./migrate.cjs");
const { downloadAndVerify } = require("./updater.cjs");
const { createAutoSave } = require("./autosave.cjs");
const { createSecretStore } = require("./secrets.cjs");

// Sabit "app://local" adresi: veriler (localStorage) her acilista ayni yerde kalir.
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

const root = path.join(__dirname, "..", ".output", "public");

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

// SMS isteği: tarayıcı kısıtına (CORS) takılmamak için ana süreçten, yalnızca İleti Merkezi adresine gider.
ipcMain.handle("quit", () => app.quit());
ipcMain.handle("http-post", async (_e, url, body) => {
  if (!String(url).startsWith("https://api.iletimerkezi.com/")) throw new Error("İzin verilmeyen adres");
  const r = await net.fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body });
  return { status: r.status, text: await r.text() };
});

// Otomatik yedek dosyaları: yazma/doğrulama/silme YALNIZCA burada; arayüz klasör veya yol veremez, sadece içerik ve geçerli dosya adı.
const docsRoot = () => path.join(app.getPath("documents"), "Anatek Yedekleri");
let autoStore = null;
const autoSave = () => (autoStore = autoStore || createAutoSave({ dir: path.join(docsRoot(), "AutoSave"), logDir: path.join(docsRoot(), "Logs") }));
const OWN_CODES = ["DISK", "FOLDER", "VERIFY", "NAME", "SIZE", "IO", "UNAVAILABLE", "VALUE", "CORRUPT", "NOTSET"];
const safe = (fn) => async (_e, ...a) => {
  try { return { ok: true, ...(await fn(...a)) }; }
  catch (e) { return { ok: false, code: (e && e.code) || "IO", message: e && OWN_CODES.includes(e.code) ? e.message : e && e.code === "ENOENT" ? "Dosya bulunamadı (elle silinmiş olabilir)." : "Beklenmeyen bir hata oluştu." }; }
};
ipcMain.handle("autosave:write", safe((text) => autoSave().write(text)));
ipcMain.handle("autosave:list", safe(() => ({ files: autoSave().list(), dir: autoSave().dir })));
ipcMain.handle("autosave:remove", safe((name) => { autoSave().remove(name); return {}; }));
ipcMain.handle("autosave:read", safe((name) => ({ text: autoSave().readText(name) })));
ipcMain.handle("autosave:openFolder", safe(async () => {
  fs.mkdirSync(autoSave().dir, { recursive: true });
  if (await shell.openPath(autoSave().dir)) throw Object.assign(new Error("Klasör açılamadı."), { code: "FOLDER" });
  return {};
}));

// Bulut yedek: kullanıcının seçtiği SENKRON KLASÖRÜNE (MEGA / Google Drive / OneDrive masaüstü uygulaması) şifreli yedek yazar.
// Klasör yolunu yalnızca bu süreç, yerel pencereden seçtirir; arayüz yol veremez.
const cloudCfgFile = () => path.join(app.getPath("userData"), "cloud.json");
const readCloudCfg = () => { try { const j = JSON.parse(fs.readFileSync(cloudCfgFile(), "utf8")); return typeof j.folder === "string" ? j : {}; } catch { return {}; } };
const cloudDir = () => { const c = readCloudCfg(); return c.folder ? path.join(c.folder, "Anatek Bulut Yedekleri") : null; };
const cloudStore = (keep) => { const dir = cloudDir(); if (!dir) throw Object.assign(new Error("Önce bir bulut klasörü seçin."), { code: "FOLDER" }); return createAutoSave({ dir, logDir: path.join(docsRoot(), "Logs"), prefix: "Anatek_Bulut", keep: Math.min(60, Math.max(1, Number(keep) || 7)) }); };
const freeBytes = (d) => { try { const st = fs.statfsSync(d); return Number(st.bavail) * Number(st.bsize); } catch { return null; } };
ipcMain.handle("cloud:getConfig", safe(() => { const c = readCloudCfg(); return { folder: c.folder || null, free: c.folder ? freeBytes(c.folder) : null }; }));
ipcMain.handle("cloud:pickFolder", safe(async () => {
  const r = await dialog.showOpenDialog({ title: "Bulut klasörünü seçin (MEGA, Google Drive veya OneDrive klasörü)", properties: ["openDirectory", "createDirectory"] });
  if (r.canceled || !r.filePaths[0]) return { cancelled: true };
  fs.writeFileSync(cloudCfgFile(), JSON.stringify({ folder: r.filePaths[0] }));
  return { folder: r.filePaths[0], free: freeBytes(r.filePaths[0]) };
}));
ipcMain.handle("cloud:clear", safe(() => { try { fs.rmSync(cloudCfgFile(), { force: true }); } catch { /* yoksay */ } return {}; }));
ipcMain.handle("cloud:write", safe((text, keep) => ({ result: cloudStore(keep).write(text), free: freeBytes(readCloudCfg().folder) })));
ipcMain.handle("cloud:list", safe(() => ({ files: cloudStore(7).list(), dir: cloudDir() })));
ipcMain.handle("cloud:remove", safe((name) => { cloudStore(7).remove(name); return {}; }));
ipcMain.handle("cloud:read", safe((name) => ({ text: cloudStore(7).readText(name) })));
ipcMain.handle("cloud:openFolder", safe(async () => {
  const d = cloudDir(); if (!d) throw Object.assign(new Error("Önce bir bulut klasörü seçin."), { code: "FOLDER" });
  fs.mkdirSync(d, { recursive: true });
  if (await shell.openPath(d)) throw Object.assign(new Error("Klasör açılamadı."), { code: "FOLDER" });
  return {};
}));
const secrets = () => createSecretStore({ file: path.join(app.getPath("userData"), "secrets.json"), safe: safeStorage });
ipcMain.handle("secret:available", safe(() => ({ available: secrets().available() })));
ipcMain.handle("secret:has", safe((n) => ({ has: secrets().has(n) })));
ipcMain.handle("secret:set", safe((n, v) => { secrets().set(n, v); return {}; }));
ipcMain.handle("secret:get", safe((n) => ({ value: secrets().get(n) })));
ipcMain.handle("secret:clear", safe((n) => { secrets().clear(n); return {}; }));

// Güncelleme: kurulum dosyası YALNIZCA bu deponun yayınından indirilir, SHA-256 doğrulanmadan çalıştırılmaz.
let updateAbort = null;
ipcMain.handle("update:cancel", () => { if (updateAbort) updateAbort.abort(); });
ipcMain.handle("update:start", async (e, repo) => {
  if (updateAbort) return { ok: false, message: "Bir indirme zaten sürüyor." };
  if (!/^[\w.-]+\/[\w.-]+$/.test(String(repo))) return { ok: false, message: "Depo bilgisi geçersiz." };
  updateAbort = new AbortController();
  const signal = updateAbort.signal;
  try {
    const base = `https://github.com/${repo}/releases/latest/download/`; // sabit adres: API kullanılmaz (hız sınırı yok)
    const url = base + "Anatek-Kurulum.exe", sumsUrl = base + "SHA256SUMS.txt";
    const res = await downloadAndVerify({ url, sumsUrl, assetName: "Anatek-Kurulum.exe", destDir: path.join(app.getPath("temp"), "Anatek-Guncelleme"), signal, fetchImpl: net.fetch, onProgress: (p) => e.sender.send("update:progress", p) });
    const err = await shell.openPath(res.file); // başarıda boş metin döner
    if (err) return { ok: false, message: `Kurulum dosyası açılamadı: ${err}` };
    setTimeout(() => app.quit(), 1500); // kurulum, çalışan uygulamayı kapatmak zorunda kalmasın
    return { ok: true, sha256: res.sha256 };
  } catch (err) {
    if (err && (err.code === "CANCELLED" || err.name === "AbortError")) return { ok: false, cancelled: true, message: "İptal edildi. Mevcut uygulamanız değişmedi." };
    return { ok: false, message: err && err.code ? err.message : "Güncelleme başarısız oldu (internet bağlantısını kontrol edin). Mevcut uygulamanız ve verileriniz değişmedi." };
  } finally { updateAbort = null; }
});

if (gotLock) app.whenReady().then(() => {
  // Eski sürümlerin veri klasörü varsa, pencere açılmadan ÖNCE doğrulanarak aktarılır (eski klasör silinmez).
  try { autoSave().cleanup(); } catch { /* klasör henüz yok */ } // yedekleme sırasında kapanmışsa kalan yarım dosyalar silinir
  const mig = migrateLegacyData({ userData: app.getPath("userData"), legacyDirs: ["UstaServisTakip", "usta-servis-takip"].map((n) => path.join(app.getPath("appData"), n)) });
  protocol.handle("app", (req) => {
    const pathname = decodeURIComponent(new URL(req.url).pathname);
    let file = path.join(root, pathname);
    if (!file.startsWith(root)) return new Response("", { status: 403 });
    // Dosya yoksa tek sayfa uygulama gibi index.html'e dus
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, "index.html");
    return net.fetch(pathToFileURL(file).toString());
  });
  const win = new BrowserWindow({ width: 1280, height: 800, minWidth: 900, minHeight: 600, autoHideMenuBar: true, title: "Anatek", webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true } });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith("app://")) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); } });
  win.loadURL("app://local/");
  if (mig.status === "migrated") dialog.showMessageBox(win, { type: "info", title: "Anatek", message: "Eski Anatek verileriniz bulundu ve aktarıldı.", detail: `${mig.files} dosya aktarıldı ve tek tek doğrulandı.\nEski klasör silinmedi:\n${mig.from}` });
  if (mig.status === "failed") dialog.showMessageBox(win, { type: "warning", title: "Anatek", message: "Eski Anatek verileri aktarılamadı.", detail: `Eski verileriniz olduğu gibi duruyor:\n${mig.from}\n\nNeden: ${mig.error}\n\nAnatek şimdilik boş veriyle açıldı. Yeni kayıt girmeden önce eski yedek dosyanızı Veri yedekleme sayfasından geri yükleyebilirsiniz.` });
});

app.on("second-instance", () => {
  const [w] = BrowserWindow.getAllWindows();
  if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
});
app.on("window-all-closed", () => app.quit());
