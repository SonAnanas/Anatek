// İndirme sayfasının "güncel sürüm" bilgisini (site/version.json) üretir. Uygulamadaki "Güncelleme var mı?" bunu okur.
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { releaseBody } from "./release-body.mjs";

export function buildSiteVersion({ version, build, notes, now = new Date() }) {
  return { version, build, publishedAt: now.toISOString(), notes };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const version = JSON.parse(readFileSync("package.json", "utf8")).version;
  const notes = releaseBody(readFileSync("src/lib/release-notes.ts", "utf8"), version);
  writeFileSync("site/version.json", JSON.stringify(buildSiteVersion({ version, build: process.env.GITHUB_RUN_NUMBER || "yerel", notes }), null, 2) + "\n");
  console.log("site/version.json:", version);
}
