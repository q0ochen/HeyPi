import { describe, expect, it } from "vitest";
import type { FetchLike } from "./api";
import { describePi, loadPiReport, statusPageLink, type PiReport } from "./pistatus";

const answer = (body: unknown, status = 200): FetchLike => async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

describe("Statuszeile", () => {
  it("holt die Zeile von der Statusseite, ohne Schlüssel mitzuschicken", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const report = await loadPiReport("https://status.pi.e-ip.eu/", async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ name: "1337-Pi", stufe: "orange", text: "Kabel gestört, läuft über WLAN", alle: [], fassung: "1.0" }));
    });
    expect(report).toEqual({ level: "orange", text: "Kabel gestört, läuft über WLAN" });
    expect(calls[0]?.url).toBe("https://status.pi.e-ip.eu/?json");
    expect(calls[0]?.init).toMatchObject({ cache: "no-store", credentials: "omit" });
    expect(calls[0]?.init.headers).toBeUndefined();
  });

  it.each([
    ["offline", (async () => { throw new TypeError("Failed to fetch"); }) as FetchLike],
    ["Fehlerseite", answer("<html>Wartung</html>", 503)],
    ["Fehler mit JSON", answer({ stufe: "gruen", text: "Alles in Ordnung" }, 500)],
    ["andere Seite", answer("<html>Platzhalter</html>")],
    ["unbekannte Stufe", answer({ stufe: "blau", text: "?" })],
    ["ohne Text", answer({ stufe: "gruen" })],
    ["leere Antwort", answer("null")],
  ])("sagt null, wenn nichts Brauchbares kommt: %s", async (_name, fetchImpl) => {
    expect(await loadPiReport("https://status.pi.e-ip.eu/", fetchImpl)).toBeNull();
  });

  it("führt zur Statusseite und bringt den Schlüssel für die Einblicke im #-Teil mit", () => {
    const key = "ab".repeat(32);
    const link = new URL(statusPageLink("https://status.pi.e-ip.eu/", key));
    expect([link.origin, link.pathname, link.search, link.hash]).toEqual(["https://status.pi.e-ip.eu", "/", "", `#einblicke=${key}`]);
    expect(statusPageLink("https://status.pi.e-ip.eu/", null)).toBe("https://status.pi.e-ip.eu/");
  });

  const green: PiReport = { level: "gruen", text: "Alles in Ordnung" };
  const red: PiReport = { level: "rot", text: "Nicht erreichbar seit 17:05 Uhr" };
  it.each([
    [undefined, null, { level: "unbekannt", text: "…" }],
    [undefined, true, { level: "unbekannt", text: "…" }],
    [green, null, green],
    [green, true, green],
    // Kein VPN unterwegs: Dem Pi geht es gut, nur dieses Gerät kommt nicht hin.
    [green, false, green],
    [red, null, red],
    [red, false, red],
    // HeyPi antwortet, also ist der Pi nicht weg.
    [red, true, { level: "orange", text: "Läuft, aber die Statusmeldung fehlt" }],
    [null, true, { level: "orange", text: "Läuft, Statusseite antwortet nicht" }],
    // Weder Pi noch Statusseite: wahrscheinlich ist dieses Gerät offline. Rot wäre geraten.
    [null, false, { level: "unbekannt", text: "Status unbekannt" }],
    [null, null, { level: "unbekannt", text: "Status unbekannt" }],
  ])("%#: %o, erreichbar %o", (report, reachable, line) => {
    expect(describePi(report, reachable)).toEqual(line);
  });
});
