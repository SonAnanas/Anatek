import { beforeEach, describe, expect, it } from "vitest";
import { normalizeLink, validateLink } from "./links";
import { describeAudit, parseDiffs } from "./audit-format";
import { ACTIONS, actionForEvent, assignBinding, comboFromEvent, getBindings, resetAll, shortcutLabel, validateCombo } from "./shortcuts";
import { fillTemplate, getSmsSettings, setSmsSetting, unresolvedVariables, varsForOrder } from "./repository";
import { getProvider } from "./sms-providers";

const ev = (code: string, o: Partial<KeyboardEvent> = {}) => ({ code, key: code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...o });
beforeEach(() => { localStorage.clear(); });

describe("bağlantılar", () => {
  it("https ekler ve doğrular", () => {
    expect(normalizeLink("kayao.to/yorum")).toBe("https://kayao.to/yorum");
    expect(validateLink("")).toBeNull();
    expect(validateLink("kayao.to/yorum")).toBeNull();
    expect(validateLink("javascript:alert(1)")).not.toBeNull();
    expect(validateLink("a b.com")).not.toBeNull();
    expect(validateLink("localhost")).not.toBeNull();
  });
  it("boş bağlantı değişkeni mesajda kalır ve engellenir", () => {
    expect(unresolvedVariables(fillTemplate("Yorum: {YorumLinki}", {}))).toEqual(["{YorumLinki}"]);
    setSmsSetting("reviewLink", "https://kayao.to/yorum");
    expect(getSmsSettings().reviewLink).toBe("https://kayao.to/yorum");
    expect(varsForOrder("yok").YorumLinki).toBe("https://kayao.to/yorum");
  });
  it("bilinmeyen sağlayıcı varsayılana düşer", () => {
    expect(getProvider("xyz").id).toBe("iletimerkezi");
    expect(getProvider("mesajussu").implemented).toBe(false);
    expect(getSmsSettings().smsProvider).toBe("iletimerkezi");
  });
});

describe("geçmiş", () => {
  it("durum değişimini okunaklı yazar", () => {
    const d = 'statusId: "a1" → "b2"; completedAt: "2026-11-22T16:19:05.447Z" → —';
    expect(parseDiffs(d)?.length).toBe(2);
    const v = describeAudit({ action: "update", createdAt: "2026-11-22T10:00:00Z", details: d }, { name: (_f, id) => ({ a1: "Yeni", b2: "Tamamlandı" } as Record<string, string>)[id] });
    const t = v.title + v.lines.join("|");
    expect(t).toContain("Durum değişti: Yeni → Tamamlandı");
    expect(t).toContain("Tamamlanma tarihi");
    expect(t).toContain("(boş)");
    expect(t).not.toContain("statusId");
    expect(t).not.toContain("T16:19");
  });
  it("tırnak içindeki ; ve : bozmaz", () => {
    const v = describeAudit({ action: "update", createdAt: "2026-01-01T00:00:00Z", details: 'note: "a; b: c" → "d"' });
    expect(v.lines[0]).toBe("Not: a; b: c → d");
  });
  it("serbest metin olduğu gibi kalır", () => {
    expect(describeAudit({ action: "update", createdAt: "2026-01-01T00:00:00Z", details: "Ödeme kaydı eklendi: 500 ₺" }).lines).toEqual(["Ödeme kaydı eklendi: 500 ₺"]);
  });
});

describe("kısayollar", () => {
  it("varsayılanlar", () => { expect(shortcutLabel("plateSearch")).toBe("Ctrl+F"); expect(shortcutLabel("save")).toBe("Ctrl+S"); });
  it("tek başına Ctrl olmaz, F5 olur, Ctrl+G olur", () => {
    expect(comboFromEvent(ev("ControlLeft", { ctrlKey: true }))).toBeNull();
    expect(validateCombo(null).ok).toBe(false);
    expect(validateCombo(comboFromEvent(ev("F5"))).ok).toBe(true);
    expect(comboFromEvent(ev("KeyG", { ctrlKey: true }))).toBe("Ctrl+G");
    expect(validateCombo("G").ok).toBe(false);
    expect(validateCombo("Ctrl+C").ok).toBe(false);
    expect(validateCombo("Ctrl+Alt+G").ok).toBe(false);
  });
  it("değiştirince etiket ve tetikleme değişir, çakışan kısayol taşınır", () => {
    assignBinding("newCustomer", "Ctrl+G");
    expect(actionForEvent(ev("KeyG", { ctrlKey: true }))).toBe("newCustomer");
    assignBinding("plateSearch", "F6");
    expect(shortcutLabel("plateSearch")).toBe("F6");
    expect(actionForEvent(ev("KeyF", { ctrlKey: true }))).toBeNull();
    const r = assignBinding("newVehicle", "Ctrl+G");
    expect(r.moved).toBe("newCustomer");
    expect(getBindings()["newCustomer"]).toBe("");
    resetAll();
    expect(shortcutLabel("plateSearch")).toBe("Ctrl+F");
    expect(ACTIONS.length).toBeGreaterThan(10);
  });
});
