// Gizli değerler (ör. bulut yedek parolası) YALNIZCA işletim sistemi şifrelemesiyle (Windows DPAPI / safeStorage) saklanır.
// Düz metin hiçbir zaman diske yazılmaz; şifreleme yoksa kaydetmeyi reddeder.
const fs = require("fs");
const fail = (code, message) => Object.assign(new Error(message), { code });
const NAME_RE = /^[a-z][a-z0-9_-]{0,31}$/;
function createSecretStore({ file, safe }) {
  const load = () => { try { const j = JSON.parse(fs.readFileSync(file, "utf8")); return j && typeof j === "object" ? j : {}; } catch (e) { if (e && e.code === "ENOENT") return {}; throw fail("CORRUPT", "Kayıtlı gizli değerler okunamadı."); } };
  const name = (n) => { if (typeof n !== "string" || !NAME_RE.test(n)) throw fail("NAME", "Geçersiz ad."); return n; };
  const need = () => { if (!safe.isEncryptionAvailable()) throw fail("UNAVAILABLE", "Bu bilgisayarda güvenli parola deposu yok; parola kaydedilemez."); };
  return {
    available: () => !!safe.isEncryptionAvailable(),
    has: (n) => typeof load()[name(n)] === "string",
    set(n, v) {
      name(n); need();
      if (typeof v !== "string" || v.length < 1 || v.length > 256) throw fail("VALUE", "Değer geçersiz.");
      const all = load(); all[n] = safe.encryptString(v).toString("base64");
      const tmp = file + ".part"; fs.writeFileSync(tmp, JSON.stringify(all)); fs.renameSync(tmp, file);
    },
    get(n) { name(n); need(); const b = load()[n]; if (typeof b !== "string") throw fail("NOTSET", "Kayıtlı değer yok."); return safe.decryptString(Buffer.from(b, "base64")); },
    clear(n) { name(n); const all = load(); delete all[n]; fs.writeFileSync(file, JSON.stringify(all)); },
  };
}
module.exports = { createSecretStore };
