import { createHash, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { insightFingerprint, insightKey } from "../src";

describe("Schlüssel für die Einblicke", () => {
  const token = "ein-zugang-mit-ümlaut-0123456789";

  it("ist aus dem Zugangsschlüssel abgeleitet, und die Statusseite prüft ihn über seinen Fingerabdruck", async () => {
    const key = await insightKey(token);
    // Gegenprobe mit einer zweiten Umsetzung; auf der Statusseite rechnet PHP: hash('sha256', $schluessel).
    expect(key).toBe(createHmac("sha256", token).update("heypi statusseite einblicke").digest("hex"));
    expect(await insightFingerprint(token)).toBe(createHash("sha256").update(key).digest("hex"));
  });

  it("verrät nichts vom Zugangsschlüssel und ändert sich mit ihm", async () => {
    const key = await insightKey(token);
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(key).not.toContain(token);
    expect(key).not.toBe(createHash("sha256").update(token).digest("hex"));
    expect(await insightKey(`${token}x`)).not.toBe(key);
    expect(await insightKey(token)).toBe(key);
  });
});
