// @vitest-environment node
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { RELEASES } from "./release-notes";
import { compareWithPage } from "./update-check";
// @ts-ignore: düz JavaScript betikler
import { buildSiteVersion } from "../../scripts/write-site-version.mjs";
// @ts-ignore
import { releaseBody } from "../../scripts/release-body.mjs";

describe("indirme sayfası sürüm bilgisi", () => {
  it("sürüm, derleme, tarih ve notları içerir; uygulama bunu 'güncel değil' diye okuyabilir", () => {
    const notes = releaseBody(fs.readFileSync(path.resolve("src/lib/release-notes.ts"), "utf8"), RELEASES[0]!.version);
    const v = buildSiteVersion({ version: RELEASES[0]!.version, build: "57", notes, now: new Date("2026-11-25T10:00:00Z") });
    expect(v).toMatchObject({ version: RELEASES[0]!.version, build: "57", publishedAt: "2026-11-25T10:00:00.000Z" });
    expect(v.notes).toContain(RELEASES[0]!.title);
    expect(compareWithPage("1.0", JSON.parse(JSON.stringify(v)), "u").state).toBe("newer");
    expect(compareWithPage(RELEASES[0]!.version, JSON.parse(JSON.stringify(v)), "u").state).toBe("current");
  });
});
