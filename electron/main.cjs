// Windows masaustu kabugu: uygulamayi yerel dosyalardan, internetsiz calistirir.
const { app, BrowserWindow, protocol, net, ipcMain, dialog, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const { pathToFileURL } = require("url");
const { migrateLegacyData } = require("./migrate.cjs");
const { downloadAndVerify } = require("./updater.cjs");
const { createAutoSave } = require("./autosave.cjs");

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
const OWN_CODES = ["DISK", "FOLDER", "VERIFY", "NAME", "SIZE", "IO"];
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
