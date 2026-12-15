// Otomatik yedek dosyalarının güvenli yazılması (yalnızca Electron ana süreci kullanır).
// Sıra: geçici (.part) dosyaya yaz → diske işle → geri oku ve doğrula → nihai ada taşı → ANCAK ŞİMDİ en eski fazlalığı sil.
// Başarısız yedekte eski dosyalara dokunulmaz; yarım (.part) dosya hiçbir zaman "başarılı yedek" olarak görünmez.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const KEEP = 3;
const MAX_BYTES = 400 * 1024 * 1024;
const makeRe = (prefix) => new RegExp(`^${prefix}_(\\d{4})-(\\d{2})-(\\d{2})_(\\d{2})-(\\d{2})(?:_(\\d+))?\\.backup$`);
const NAME_RE = /^Anatek_AutoSave_(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})(?:_(\d+))?\.backup$/;
const pad = (n) => String(n).padStart(2, "0");
const fail = (code, message) => Object.assign(new Error(message), { code });

function mapFsError(e) {
  if (e && e.code && ["DISK", "FOLDER", "VERIFY", "NAME", "SIZE"].includes(e.code) && e.message) return e;
  const c = e && e.code;
  if (c === "ENOSPC" || c === "EDQUOT") return fail("DISK", "Disk alanı yetersiz. Yer açıp tekrar deneyin; mevcut yedekleriniz korundu.");
  if (["EACCES", "EPERM", "ENOENT", "EROFS", "EBUSY", "ENOTDIR"].includes(c)) return fail("FOLDER", "Yedek klasörüne erişilemedi (izin yok, klasör kilitli veya silinmiş olabilir). Mevcut yedekleriniz korundu.");
  return fail("IO", "Yedek dosyası yazılamadı. Mevcut yedekleriniz korundu.");
}
const fileNameFor = (prefix, d, n = 0) => `${prefix}_${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}${n ? `_${n}` : ""}.backup`;
const fileName = (d, n = 0) => fileNameFor("Anatek_AutoSave", d, n);
const sortKeyOf = (re) => (name) => { const m = re.exec(name); return m ? `${m[1]}${m[2]}${m[3]}${m[4]}${m[5]}${String(m[6] || 0).padStart(4, "0")}` : ""; };
const createdAtOfRe = (re) => (name) => { const m = re.exec(name); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).toISOString() : null; };

/** Dosya içeriği geçerli bir Anatek yedeği mi? Şifresiz yedekte SHA-256 de denetlenir. */
function verifyBackupText(text) {
  let f;
  try { f = JSON.parse(text); } catch { return { ok: false, reason: "JSON okunamadı" }; }
  if (!f || f.format !== "otoservis-backup" || typeof f.payload !== "string" || typeof f.sha256 !== "string") return { ok: false, reason: "Anatek yedeği değil" };
  if (!f.encrypted && crypto.createHash("sha256").update(f.payload, "utf8").digest("hex") !== f.sha256) return { ok: false, reason: "Bütünlük kontrolü tutmadı" };
  return { ok: true };
}

function createAutoSave({ dir, logDir, now = () => new Date(), fsx = fs, statfs = (d) => fs.statfsSync(d), minFree = 20 * 1024 * 1024, keep = KEEP, prefix = "Anatek_AutoSave" }) {
  const NAME_RE = makeRe(prefix), sortKey = sortKeyOf(NAME_RE), createdAtOf = createdAtOfRe(NAME_RE);
  const fileName = (d, n = 0) => fileNameFor(prefix, d, n);
  const log = (msg) => {
    try {
      fsx.mkdirSync(logDir, { recursive: true });
      const f = path.join(logDir, "autosave.log");
      try { if (fsx.statSync(f).size > 512 * 1024) fsx.renameSync(f, f + ".old"); } catch { /* ilk yazım */ }
      fsx.appendFileSync(f, `${now().toISOString()} ${msg}\n`);
    } catch { /* günlük yazılamazsa yedeği engellemez */ }
  };
  const names = () => { try { return fsx.readdirSync(dir).filter((n) => NAME_RE.test(n)); } catch { return []; } };
  const readVerified = (name) => { try { return verifyBackupText(fsx.readFileSync(path.join(dir, name), "utf8")); } catch { return { ok: false, reason: "Dosya okunamadı" }; } };
  const safeName = (name) => { if (typeof name !== "string" || !NAME_RE.test(name)) throw fail("NAME", "Geçersiz yedek dosyası adı."); return name; };

  function write(text) {
    if (typeof text !== "string" || !text || text.length > MAX_BYTES) throw fail("SIZE", "Yedek içeriği geçersiz veya çok büyük.");
    try { fsx.mkdirSync(dir, { recursive: true }); } catch (e) { log("HATA klasör: " + (e && e.code)); throw mapFsError(e); }
    const bytes = Buffer.byteLength(text);
    try { const st = statfs(dir); if (Number(st.bavail) * Number(st.bsize) < bytes * 2 + minFree) { log("HATA disk alanı yetersiz"); throw fail("DISK", "Disk alanı yetersiz. Yer açıp tekrar deneyin; mevcut yedekleriniz korundu."); } }
    catch (e) { if (e && e.code === "DISK") throw e; /* statfs desteklenmiyorsa yazarken yakalanır */ }
    const d = now(); let n = 0, name = fileName(d);
    while (fsx.existsSync(path.join(dir, name))) name = fileName(d, ++n + 1);
    const part = path.join(dir, name + ".part"), final = path.join(dir, name);
    const dropPart = () => { try { fsx.rmSync(part, { force: true }); } catch { /* yoksay */ } };
    try {
      const fd = fsx.openSync(part, "w");
      try { fsx.writeSync(fd, text); fsx.fsyncSync(fd); } finally { fsx.closeSync(fd); }
    } catch (e) { dropPart(); log("HATA yazma: " + (e && e.code)); throw mapFsError(e); }
    let back, v;
    try { back = fsx.readFileSync(part, "utf8"); v = verifyBackupText(back); } catch (e) { dropPart(); throw mapFsError(e); }
    if (back !== text || !v.ok) { dropPart(); log("HATA doğrulama: " + (v.reason || "içerik farklı")); throw fail("VERIFY", "Yedek dosyası doğrulanamadı (bozuk yazılmış). Mevcut yedekleriniz korundu."); }
    try { fsx.renameSync(part, final); } catch (e) { dropPart(); throw mapFsError(e); }
    // Yeni yedek başarılı: şimdi geçerli yedekleri tarihe göre sırala, yalnızca fazlalığı sil (bozuk dosyalara dokunulmaz).
    const valid = names().filter((x) => x === name || readVerified(x).ok).sort((a, b) => sortKey(b).localeCompare(sortKey(a)));
    const removed = [];
    for (const old of valid.slice(keep)) { try { fsx.unlinkSync(path.join(dir, old)); removed.push(old); } catch (e) { log("UYARI eski yedek silinemedi: " + old); } }
    log(`BAŞARILI ${name} (${bytes} bayt)${removed.length ? ` | silinen eski: ${removed.join(", ")}` : ""}`);
    return { name, bytes, createdAt: createdAtOf(name), removed };
  }

  function list() {
    return names().map((name) => {
      let size = 0; try { size = fsx.statSync(path.join(dir, name)).size; } catch { /* kaybolmuş */ }
      const v = readVerified(name);
      return { name, size, createdAt: createdAtOf(name), ok: v.ok, reason: v.ok ? undefined : v.reason };
    }).sort((a, b) => sortKey(b.name).localeCompare(sortKey(a.name)));
  }
  /** Yarım kalmış (.part) dosyaları siler: uygulama yedekleme sırasında kapanmış demektir. */
  function cleanup() {
    let n = 0;
    try { for (const f of fsx.readdirSync(dir)) if (f.endsWith(".part")) { try { fsx.rmSync(path.join(dir, f), { force: true }); n++; } catch { /* yoksay */ } } } catch { /* klasör yok */ }
    if (n) log(`Yarım kalmış ${n} geçici dosya temizlendi`);
    return n;
  }
  function remove(name) { fsx.unlinkSync(path.join(dir, safeName(name))); log("Kullanıcı sildi: " + name); }
  function readText(name) {
    const p = path.join(dir, safeName(name));
    if (fsx.statSync(p).size > MAX_BYTES) throw fail("SIZE", "Dosya çok büyük.");
    return fsx.readFileSync(p, "utf8");
  }
  return { write, list, remove, readText, cleanup, dir };
}
module.exports = { createAutoSave, verifyBackupText, NAME_RE: makeRe("Anatek_AutoSave"), KEEP, fileName };
