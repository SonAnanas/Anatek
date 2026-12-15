import { describe, expect, it } from "vitest";
import { checkForUpdate, compareVersions, compareWithPage, getStoredUpdate, maybeCheckUpdate, pageUrlOf } from "./update-check";

const page = (info: unknown, status = 200) => (async () => new Response(JSON.stringify(info), { status })) as unknown as typeof fetch;
const PAGE = { version: "1.2.7", build: "57", publishedAt: "2026-11-25T10:00:00Z", notes: "Yeni sürüm notları" };

describe("sürüm karşılaştırma", () => {
  it("sayısal karşılaştırır (1.2.10 > 1.2.9), eksik parçaları sıfır sayar", () => {
    expect(compareVersions("1.2.7", "1.2.6")).toBe(1);
    expect(compareVersions("1.2.6", "1.2.7")).toBe(-1);
    expect(compareVersions("1.2.7", "1.2.7")).toBe(0);
    expect(compareVersions("1.2.10", "1.2.9")).toBe(1);
    expect(compareVersions("1.3", "1.2.9")).toBe(1);
    expect(compareVersions("1.2", "1.2.0")).toBe(0);
  });
  it("sayfa sürümü yüklüden büyükse güncel DEĞİL; eşitse güncel; yüklü büyükse sorun yok", () => {
    expect(compareWithPage("1.2.6", PAGE, "https://x/")).toMatchObject({ state: "newer", latest: "1.2.7", latestBuild: "57", notes: "Yeni sürüm notları", pageUrl: "https://x/" });
    expect(compareWithPage("1.2.7", PAGE, "https://x/")).toMatchObject({ state: "current", message: "Güncelsiniz (sürüm 1.2.7)." });
    const ahead = compareWithPage("1.2.8", PAGE, "https://x/");
    expect(ahead.state).toBe("current");
    expect(ahead.message).toContain("eski görünüyor");
  });
  it("bozuk sürüm bilgisini güncelleme sanmaz", () => {
    for (const v of [undefined, "", "abc", "1.x", 5, "v1.2.7"]) expect(compareWithPage("1.2.6", { version: v }, "u").state).toBe("unknown");
  });
  it("sayfa adresi depo adından türetilir", () => {
    expect(pageUrlOf("SonAnanas/Anatek")).toBe("https://sonananas.github.io/Anatek/");
    expect(pageUrlOf("")).toBe("");
    expect(pageUrlOf("yanlis")).toBe("");
  });
});

describe("sayfadan kontrol", () => {
  it("sürüm bilgisini önbelleksiz okur ve karşılaştırır", async () => {
    let seen = "", init: RequestInit | undefined;
    const f = (async (u: string, o?: RequestInit) => { seen = u; init = o; return new Response(JSON.stringify(PAGE)); }) as unknown as typeof fetch;
    expect(await checkForUpdate(f, "SonAnanas/Anatek", "1.2.6")).toMatchObject({ state: "newer", latest: "1.2.7" });
    expect(seen).toMatch(/^https:\/\/sonananas\.github\.io\/Anatek\/version\.json\?t=\d+$/);
    expect(init).toMatchObject({ cache: "no-store" });
  });
  it("sayfa yayınlanmamış (404), sunucu hatası, ağ yok, depo bilgisi yok: çökmeden anlaşılır mesaj", async () => {
    expect((await checkForUpdate(page({}, 404), "a/b", "1.0")).message).toContain("henüz yayınlanmamış");
    expect((await checkForUpdate(page({}, 500), "a/b", "1.0")).message).toContain("hata 500");
    const down = (async () => { throw new Error("ağ yok"); }) as unknown as typeof fetch;
    expect((await checkForUpdate(down, "a/b", "1.0")).message).toContain("internet var mı");
    expect((await checkForUpdate(page(PAGE), "", "1.0")).state).toBe("unknown");
  });
});

describe("arka plan kontrolü (Genel bakış uyarısı)", () => {
  it("12 saat içinde tekrar sorgulamaz; ulaşılamazsa kaydetmez", async () => {
    localStorage.clear();
    let calls = 0;
    const counted = (async () => { calls++; return new Response(JSON.stringify({ version: "1.2.8" })); }) as unknown as typeof fetch;
    const t0 = Date.now();
    expect(await maybeCheckUpdate(counted, t0, "a/b", "1.2.7")).toMatchObject({ state: "newer", latest: "1.2.8" });
    expect(await maybeCheckUpdate(counted, t0 + 3600_000, "a/b", "1.2.7")).toMatchObject({ latest: "1.2.8" });
    expect(calls).toBe(1);
    await maybeCheckUpdate(counted, t0 + 13 * 3600_000, "a/b", "1.2.7");
    expect(calls).toBe(2);
    localStorage.clear();
    const down = (async () => { throw new Error("ağ yok"); }) as unknown as typeof fetch;
    expect(await maybeCheckUpdate(down, t0, "a/b", "1.2.7")).toBeNull();
    expect(getStoredUpdate()).toBeNull();
    expect(await maybeCheckUpdate(counted, t0, "", "1.2.7")).toBeNull();
  });
});
