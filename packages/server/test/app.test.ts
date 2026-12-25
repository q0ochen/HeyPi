import { existsSync, mkdtempSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { answers, insightFingerprint, type PowerlineState } from "@heypi/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { FakeCalendar } from "../src/calendar/fake";
import { NO_CALENDAR_HINT, type CalendarPort } from "../src/calendar/port";
import { FakeMusic } from "../src/music/fake";
import { MusicUnavailableError } from "../src/music/port";
import { FilePowerline, PICKUP_MS, STALE_MS, type PowerlinePort } from "../src/powerline";
import { FileReboot, type RebootPort } from "../src/reboot";
import { FakeVolume, VolumeUnavailableError } from "../src/volume/port";
import { FakeWeather } from "../src/weather/fake";
import { parsePlaces } from "../src/weather/places";

const TOKEN = "test-zugang-0123456789abcdef";
const auth = { authorization: `Bearer ${TOKEN}` };

async function app(music = new FakeMusic(), webDir: string | null = null) {
  return buildApp({ token: TOKEN, music, webDir, version: "9.9.9" });
}

describe("Schnittstelle", () => {
  it("meldet sich gesund, ohne Zugangsschlüssel", async () => {
    const server = await app();
    const response = await server.inject({ method: "GET", url: "/api/gesund" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true, version: "9.9.9" });
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("nennt den Fingerabdruck für die Statusseite nur Programmen auf dem Pi selbst", async () => {
    const server = await app();
    const local = await server.inject({ method: "GET", url: "/api/statusseite" });
    expect(local.statusCode).toBe(200);
    expect(local.json()).toEqual({ einblicke: await insightFingerprint(TOKEN) });
    // Über nginx steht das andere Gerät hinten in X-Forwarded-For, auch wenn es sich vorn als der Pi ausgibt.
    for (const forwarded of ["192.168.137.20", "127.0.0.1, 192.168.178.21"]) {
      const remote = await server.inject({ method: "GET", url: "/api/statusseite", headers: { ...auth, "x-forwarded-for": forwarded } });
      expect(remote.statusCode).toBe(404);
      expect(remote.body).not.toContain(await insightFingerprint(TOKEN));
    }
  });

  it.each([
    ["ohne Kopfzeile", {}],
    ["mit falschem Schlüssel", { authorization: "Bearer falsch" }],
    ["mit anderem Verfahren", { authorization: `Basic ${TOKEN}` }],
    ["mit angehängtem Text", { authorization: `Bearer ${TOKEN} x` }],
  ])("lehnt Befehle %s ab", async (_name, headers) => {
    const music = new FakeMusic();
    const server = await app(music);
    const response = await server.inject({ method: "POST", url: "/api/befehl", headers, payload: { text: "Pause" } });
    expect(response.statusCode).toBe(401);
    expect(response.headers["www-authenticate"]).toBe('Bearer realm="HeyPi"');
    expect(response.json()).toMatchObject({ verstanden: false, antwort: "Der Zugangsschlüssel für HeyPi fehlt oder stimmt nicht." });
    expect(music.calls).toEqual([]);
  });

  it("schützt auch anders geschriebene Adressen", async () => {
    const server = await app();
    for (const url of ["/api/%62efehl", "/api//befehl", "/api/befehl?x=1"]) {
      const response = await server.inject({ method: "POST", url, payload: { text: "Pause" } });
      expect([401, 404]).toContain(response.statusCode);
    }
    const status = await server.inject({ method: "GET", url: "/api/status/" });
    expect([401, 404]).toContain(status.statusCode);
  });

  it("führt einen Satz aus und nennt, was erkannt wurde", async () => {
    const music = new FakeMusic();
    const server = await app(music);
    const response = await server.inject({ method: "POST", url: "/api/befehl", headers: auth, payload: { text: " Hey Pi, spiel Queen " } });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      verstanden: true,
      aktion: "play",
      antwort: "Ich spiele Musik von Queen.",
      gespielt: { art: "artist", name: "Queen", kuenstler: [] },
      erkannt: "Hey Pi, spiel Queen",
    });
  });

  it("nimmt den ersten verständlichen Kandidaten", async () => {
    const server = await app();
    const response = await server.inject({
      method: "POST",
      url: "/api/befehl",
      headers: auth,
      payload: { kandidaten: ["Hey Pi Spielmusik von", "Hey Pi spiel Musik von Queen", "Hey Pi spiel Musik von Quinn"] },
    });
    expect(response.json()).toMatchObject({ verstanden: true, erkannt: "Hey Pi spiel Musik von Queen" });
  });

  it("antwortet auch auf leere Sätze mit etwas Vorlesbarem", async () => {
    const server = await app();
    const response = await server.inject({ method: "POST", url: "/api/befehl", headers: auth, payload: { text: "   " } });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ verstanden: false, aktion: "unknown", antwort: "Ja? Sag zum Beispiel: Spiel Musik von Norah Jones.", erkannt: "" });
  });

  it.each([
    ["falscher Typ", { text: 42 }],
    ["zu langer Text", { text: "x".repeat(501) }],
    ["zu viele Kandidaten", { kandidaten: Array.from({ length: 11 }, () => "Pause") }],
    ["kein JSON", "Pause"],
  ])("weist ungültige Anfragen ab: %s", async (_name, payload) => {
    const server = await app();
    const response = await server.inject({
      method: "POST",
      url: "/api/befehl",
      headers: { ...auth, "content-type": typeof payload === "string" ? "text/plain" : "application/json" },
      payload: typeof payload === "string" ? payload : JSON.stringify(payload),
    });
    expect([400, 415]).toContain(response.statusCode);
    expect(response.json()).toMatchObject({ verstanden: false, antwort: "Das konnte ich nicht lesen. Schick mir einen Satz als Text." });
  });

  it("meldet den Status der Musik", async () => {
    const music = new FakeMusic();
    const server = await app(music);
    await server.inject({ method: "POST", url: "/api/befehl", headers: auth, payload: { text: "spiel Hallelujah von Jeff Buckley" } });
    const response = await server.inject({ method: "GET", url: "/api/status", headers: auth });
    expect(response.json()).toEqual({
      version: "9.9.9",
      statusseite: null,
      countdown: null,
      neustart: { pi: false, powerline: null },
      musik: {
        erreichbar: true,
        zustand: "playing",
        titel: "Hallelujah",
        kuenstler: "Jeff Buckley",
        art: "track",
        lautstaerke: 30,
        wiederholen: "off",
        zufall: false,
        endlos: false,
        favorit: false,
      },
    });
    await server.inject({ method: "POST", url: "/api/befehl", headers: auth, payload: { text: "spiel Radio Bayern 3" } });
    const radio = await server.inject({ method: "GET", url: "/api/status", headers: auth });
    expect(radio.json()).toMatchObject({ musik: { titel: "BAYERN 3", kuenstler: null, art: "radio" } });
  });

  it("schaltet Wiederholung und Zufall und meldet beides im Status", async () => {
    const music = new FakeMusic();
    const server = await app(music);
    const say = (text: string) => server.inject({ method: "POST", url: "/api/befehl", headers: auth, payload: { text } });
    const status = async () => (await server.inject({ method: "GET", url: "/api/status", headers: auth })).json().musik;
    await say("spiel Hallelujah von Jeff Buckley");
    expect((await say("Lied wiederholen")).json()).toMatchObject({
      verstanden: true,
      aktion: "repeat",
      antwort: "Wiederholung an: Das Lied läuft in Dauerschleife.",
    });
    expect((await say("Zufallswiedergabe an")).json()).toMatchObject({ aktion: "shuffle", antwort: "Zufallswiedergabe an." });
    expect(await status()).toMatchObject({ wiederholen: "one", zufall: true });
    await say("Wiederholung aus");
    await say("Zufallswiedergabe aus");
    expect(await status()).toMatchObject({ wiederholen: "off", zufall: false });
    // Ein Sender mischt selbst: unbekannt im Status, und Schalten erklärt, warum es nicht geht.
    await say("Sender aus diesem Lied");
    expect(await status()).toMatchObject({ wiederholen: null, zufall: null, endlos: null });
    expect((await say("Lied wiederholen")).json()).toMatchObject({
      verstanden: true,
      antwort: "Bei einem Sender geht das nicht: Er sucht die Lieder selbst aus.",
    });
  });

  it("meldet im Status, wenn Music Assistant fehlt", async () => {
    const music = new FakeMusic();
    music.failure = new MusicUnavailableError("weg");
    const server = await app(music);
    const response = await server.inject({ method: "GET", url: "/api/status", headers: auth });
    expect(response.json()).toEqual({
      version: "9.9.9",
      statusseite: null,
      countdown: null,
      neustart: { pi: false, powerline: null },
      musik: {
        erreichbar: false,
        zustand: "unknown",
        titel: null,
        kuenstler: null,
        art: null,
        lautstaerke: null,
        wiederholen: null,
        zufall: null,
        endlos: null,
        favorit: null,
        fehler: "Music Assistant antwortet gerade nicht.",
      },
    });
  });

  it("antwortet auf Unbekanntes mit 404", async () => {
    const server = await app();
    const response = await server.inject({ method: "GET", url: "/gibt-es-nicht" });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ fehler: "Nicht gefunden." });
  });
});

describe("Lautstärke des Pi", () => {
  it("zeigt im Status die Lautstärke des Pi und stellt sie per Befehl", async () => {
    const music = new FakeMusic();
    const volume = new FakeVolume(25);
    const server = await buildApp({ token: TOKEN, music, volume, version: "9.9.9" });
    const status = await server.inject({ method: "GET", url: "/api/status", headers: auth });
    expect(status.json().musik.lautstaerke).toBe(25);
    const command = await server.inject({ method: "POST", url: "/api/befehl", headers: auth, payload: { text: "lauter" } });
    expect(command.json().antwort).toBe("Lautstärke 30 Prozent.");
    expect(volume.level).toBe(30);
    expect(music.volume).toBe(30);
  });

  it("fragt die Lautstärke nicht ab, wenn der Monitor ohne fragt", async () => {
    const volume = new FakeVolume(25);
    const server = await buildApp({ token: TOKEN, music: new FakeMusic(), volume, version: "9.9.9" });
    const status = await server.inject({ method: "GET", url: "/api/status?lautstaerke=nein", headers: auth });
    expect(status.json().musik).toMatchObject({ erreichbar: true, lautstaerke: null });
    expect(volume.reads).toBe(0);
  });

  it("zeigt keine Lautstärke, wenn der Helfer fehlt", async () => {
    const volume = new FakeVolume();
    volume.failure = new VolumeUnavailableError("aus");
    const server = await buildApp({ token: TOKEN, music: new FakeMusic(), volume, version: "9.9.9" });
    const status = await server.inject({ method: "GET", url: "/api/status", headers: auth });
    expect(status.json().musik).toMatchObject({ erreichbar: true, lautstaerke: null });
  });
});

describe("Kalender neu laden", () => {
  it("reicht ?neu=ja als sofortiges Neuladen an den Kalender weiter", async () => {
    const seen: (boolean | undefined)[] = [];
    const calendar: CalendarPort = {
      events: async (_from, _until, options) => {
        seen.push(options?.fresh);
        return { erreichbar: true, stand: null, zeitzone: "Europe/Berlin", kalender: [], termine: [] };
      },
    };
    const server = await buildApp({ token: TOKEN, music: new FakeMusic(), calendar, version: "9.9.9" });
    await server.inject({ method: "GET", url: "/api/kalender?von=2026-12-07&bis=2026-12-13", headers: auth });
    await server.inject({ method: "GET", url: "/api/kalender?von=2026-12-07&bis=2026-12-13&neu=ja", headers: auth });
    const wrong = await server.inject({ method: "GET", url: "/api/kalender?von=2026-12-07&bis=2026-12-13&neu=bitte", headers: auth });
    expect(seen).toEqual([false, true]);
    expect(wrong.statusCode).toBe(400);
  });
});

describe("Kalender und Monitor-Schlüssel", () => {
  const MONITOR = "monitor-zugang-0123456789";
  const monitorAuth = { authorization: `Bearer ${MONITOR}` };

  async function calendarApp(withCalendar = true) {
    return buildApp({
      token: TOKEN,
      monitorToken: MONITOR,
      music: new FakeMusic(),
      calendar: withCalendar ? new FakeCalendar("Europe/Berlin") : undefined,
      version: "9.9.9",
    });
  }

  it("liefert die Termine einer Woche, auch mit dem Monitor-Schlüssel", async () => {
    const server = await calendarApp();
    for (const headers of [auth, monitorAuth]) {
      const response = await server.inject({ method: "GET", url: "/api/kalender?von=2026-12-07&bis=2026-12-13", headers });
      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body).toMatchObject({ erreichbar: true, zeitzone: "Europe/Berlin" });
      expect(body.termine.map((entry: { titel: string }) => entry.titel)).toContain("Teamsitzung · KW 50");
      expect(body.termine.map((entry: { titel: string }) => entry.titel)).not.toContain("Teamsitzung · KW 51");
    }
  });

  it("lässt den Monitor-Schlüssel lesen und Musik steuern", async () => {
    const server = await calendarApp();
    expect((await server.inject({ method: "GET", url: "/api/status", headers: monitorAuth })).statusCode).toBe(200);
    const command = await server.inject({ method: "POST", url: "/api/befehl", headers: monitorAuth, payload: { kandidaten: ["Queen", "spiel Queen"] } });
    expect(command.statusCode).toBe(200);
    expect(command.json()).toMatchObject({ verstanden: true, antwort: "Ich spiele Musik von Queen." });
    const wrong = await server.inject({ method: "GET", url: "/api/kalender?von=2026-12-07&bis=2026-12-13", headers: { authorization: "Bearer falsch" } });
    expect(wrong.statusCode).toBe(401);
  });

  it.each([
    ["ohne bis", "von=2026-12-07"],
    ["mit falschem Datum", "von=2026-12-07&bis=2026-12-32"],
    ["rückwärts", "von=2026-12-13&bis=2026-12-07"],
    ["über sechs Wochen", "von=2026-12-01&bis=2027-01-12"],
    ["mit Text", "von=heute&bis=morgen"],
  ])("lehnt Bereiche %s ab", async (_name, query) => {
    const server = await calendarApp();
    const response = await server.inject({ method: "GET", url: `/api/kalender?${query}`, headers: auth });
    expect(response.statusCode).toBe(400);
  });

  it("nimmt genau sechs Wochen an", async () => {
    const server = await calendarApp();
    const response = await server.inject({ method: "GET", url: "/api/kalender?von=2026-12-07&bis=2027-01-17", headers: auth });
    expect(response.statusCode).toBe(200);
  });

  it("nennt der Konsole die Kalender für langes OK, auch mit dem Monitor-Schlüssel", async () => {
    const server = await buildApp({ token: TOKEN, monitorToken: MONITOR, music: new FakeMusic(), consoleHide: ["Work & Family"] });
    for (const headers of [auth, monitorAuth]) {
      const response = await server.inject({ method: "GET", url: "/api/konsole", headers });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ ausblenden: ["Work & Family"] });
    }
    expect((await server.inject({ method: "GET", url: "/api/konsole" })).statusCode).toBe(401);
    const none = await calendarApp();
    expect((await none.inject({ method: "GET", url: "/api/konsole", headers: auth })).json()).toEqual({ ausblenden: [] });
  });

  it("sagt ohne eingetragenen Kalender, wie man ihn einträgt", async () => {
    const server = await calendarApp(false);
    const response = await server.inject({ method: "GET", url: "/api/kalender?von=2026-12-07&bis=2026-12-13", headers: auth });
    expect(response.json()).toEqual({ erreichbar: false, stand: null, zeitzone: "Europe/Berlin", kalender: [], termine: [], fehler: NO_CALENDAR_HINT });
  });
});

describe("Wetter am Ort", () => {
  const MONITOR = "monitor-zugang-0123456789";
  const places = parsePlaces("Sonneberg 192.168.137.0/24 50.35 11.17; Bamberg 192.168.178.0/24 49.89 10.89");

  async function weatherApp(withPlaces = true) {
    return buildApp({ token: TOKEN, monitorToken: MONITOR, music: new FakeMusic(), places: withPlaces ? places : [], weather: new FakeWeather("Europe/Berlin"), version: "9.9.9" });
  }

  it("wählt den Ort am Netz des Fernsehers (über nginx), auch mit dem Monitor-Schlüssel", async () => {
    const server = await weatherApp();
    const headers = { authorization: `Bearer ${MONITOR}`, "x-forwarded-for": "192.168.178.175" };
    const response = await server.inject({ method: "GET", url: "/api/wetter", headers });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ ort: "Bamberg", jetzt: { temperatur: 4.2, wetter: "cloudy" }, warnungen: ["Glätte"] });
    const sonneberg = await server.inject({ method: "GET", url: "/api/wetter", headers: { ...auth, "x-forwarded-for": "192.168.137.20" } });
    expect(sonneberg.json()).toMatchObject({ ort: "Sonneberg" });
    expect((await server.inject({ method: "GET", url: "/api/wetter" })).statusCode).toBe(401);
  });

  it("nimmt einen Ort auch nach Namen und sagt, wenn keiner passt", async () => {
    const server = await weatherApp();
    expect((await server.inject({ method: "GET", url: "/api/wetter?ort=sonneberg", headers: auth })).json()).toMatchObject({ ort: "Sonneberg" });
    expect((await server.inject({ method: "GET", url: "/api/wetter?ort=Nürnberg", headers: auth })).json()).toMatchObject({
      ort: null,
      fehler: "Den Ort „Nürnberg“ gibt es nicht.",
    });
    const stranger = await server.inject({ method: "GET", url: "/api/wetter", headers: { ...auth, "x-forwarded-for": "10.6.0.2" } });
    expect(stranger.json()).toMatchObject({ ort: null, jetzt: null, fehler: "Kein Ort für die Adresse 10.6.0.2 – sudo heypi wetter" });
    const none = await weatherApp(false);
    expect((await none.inject({ method: "GET", url: "/api/wetter", headers: auth })).json()).toMatchObject({
      ort: null,
      fehler: "Kein Ort eingerichtet – auf dem Pi: sudo heypi wetter",
      quelle: "Deutscher Wetterdienst (über Bright Sky)",
    });
  });
});

describe("TV-App zum Nachinstallieren", () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "heypi-apk-"));
    writeFileSync(join(dir, "heypi-konsole.apk"), "PK\u0003\u0004 apk");
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("liefert die APK ohne Schlüssel unter einer kurzen Adresse", async () => {
    const server = await buildApp({ token: TOKEN, music: new FakeMusic(), tvApp: join(dir, "heypi-konsole.apk"), version: "9.9.9" });
    const response = await server.inject({ method: "GET", url: "/heypi.apk" });
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toBe("application/vnd.android.package-archive");
    expect(response.headers["content-disposition"]).toBe('attachment; filename="heypi-konsole-9.9.9.apk"');
    expect(response.body).toBe("PK\u0003\u0004 apk");
  });

  it("sagt, wenn sie nicht auf dem Pi liegt", async () => {
    for (const tvApp of [undefined, join(dir, "fehlt.apk")]) {
      const server = await buildApp({ token: TOKEN, music: new FakeMusic(), tvApp });
      const response = await server.inject({ method: "GET", url: "/heypi.apk" });
      expect(response.statusCode).toBe(404);
      expect(response.body).toContain("sudo heypi update");
    }
  });
});

describe("Web-App", () => {
  let webDir: string;

  beforeAll(() => {
    webDir = mkdtempSync(join(tmpdir(), "heypi-web-"));
    mkdirSync(join(webDir, "assets"));
    writeFileSync(join(webDir, "index.html"), "<!doctype html><title>HeyPi</title>");
    writeFileSync(join(webDir, "monitor.html"), "<!doctype html><title>HeyPi · Monitor</title>");
    writeFileSync(join(webDir, "konsole.html"), "<!doctype html><title>HeyPi · Konsole</title>");
    writeFileSync(join(webDir, "assets", "index-abc123.js"), "console.log('HeyPi');");
  });

  afterAll(() => rmSync(webDir, { recursive: true, force: true }));

  it("liefert die Seite mit strenger Content-Security-Policy und ohne Zwischenspeicher", async () => {
    const server = await app(new FakeMusic(), webDir);
    const response = await server.inject({ method: "GET", url: "/" });
    expect(response.statusCode).toBe(200);
    expect(response.body).toContain("<title>HeyPi</title>");
    expect(response.headers["content-security-policy"]).toContain("default-src 'self'");
    expect(response.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(response.headers["cache-control"]).toBe("no-cache");
  });

  it("liefert die Monitor-Seite unter /monitor", async () => {
    const server = await app(new FakeMusic(), webDir);
    const response = await server.inject({ method: "GET", url: "/monitor" });
    expect(response.statusCode).toBe(200);
    expect(response.body).toContain("<title>HeyPi · Monitor</title>");
    expect(response.headers["content-security-policy"]).toContain("default-src 'self'");
    expect(response.headers["cache-control"]).toBe("no-cache");
  });

  it("liefert die Konsole für den Fernseher unter /konsole", async () => {
    const server = await app(new FakeMusic(), webDir);
    const response = await server.inject({ method: "GET", url: "/konsole" });
    expect(response.statusCode).toBe(200);
    expect(response.body).toContain("<title>HeyPi · Konsole</title>");
    expect(response.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(response.headers["cache-control"]).toBe("no-cache");
  });

  it("lässt Dateien mit Prüfsumme lange im Zwischenspeicher", async () => {
    const server = await app(new FakeMusic(), webDir);
    const response = await server.inject({ method: "GET", url: "/assets/index-abc123.js" });
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
  });

  it("liefert nichts außerhalb des Ordners", async () => {
    const server = await app(new FakeMusic(), webDir);
    const response = await server.inject({ method: "GET", url: "/../package.json" });
    expect(response.statusCode).toBe(404);
  });

  it("kommt ohne gebaute Web-App aus", async () => {
    const server = await app(new FakeMusic(), join(webDir, "fehlt"));
    expect((await server.inject({ method: "GET", url: "/" })).statusCode).toBe(404);
  });
});

describe("Neustart des Pi", () => {
  class FakeReboot implements RebootPort {
    requests = 0;
    async request(): Promise<void> {
      this.requests += 1;
    }
  }

  it("stößt den Neustart mit dem Hauptschlüssel an", async () => {
    const reboot = new FakeReboot();
    const server = await buildApp({ token: TOKEN, music: new FakeMusic(), reboot, version: "9.9.9" });
    const response = await server.inject({ method: "POST", url: "/api/neustart", headers: auth });
    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({ verstanden: true, aktion: "reboot", antwort: answers.rebooting });
    expect(reboot.requests).toBe(1);
  });

  it("sagt mit eingetragenem Adapter, dass er mit neu startet (das macht heypi-neustart.service, nicht HeyPi)", async () => {
    const reboot = new FakeReboot();
    const powerline: PowerlinePort = {
      state: () => ({ zustand: "bereit" }),
      request: () => Promise.reject(new Error("nicht hier")),
    };
    const server = await buildApp({ token: TOKEN, music: new FakeMusic(), reboot, powerline, version: "9.9.9" });
    const response = await server.inject({ method: "POST", url: "/api/neustart", headers: auth });
    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({ verstanden: true, aktion: "reboot", antwort: answers.rebootingWithPowerline });
    expect(reboot.requests).toBe(1);
  });

  it("lässt den Monitor-Schlüssel und Fremde nicht neu starten", async () => {
    const reboot = new FakeReboot();
    const monitorToken = "monitor-0123456789";
    const server = await buildApp({ token: TOKEN, monitorToken, music: new FakeMusic(), reboot, version: "9.9.9" });
    const monitor = await server.inject({ method: "POST", url: "/api/neustart", headers: { authorization: `Bearer ${monitorToken}` } });
    expect(monitor.statusCode).toBe(403);
    const stranger = await server.inject({ method: "POST", url: "/api/neustart" });
    expect(stranger.statusCode).toBe(401);
    expect(reboot.requests).toBe(0);
  });

  it("sagt, wenn der Knopf nicht eingerichtet ist oder der Vermerk nicht geht", async () => {
    const without = await buildApp({ token: TOKEN, music: new FakeMusic(), version: "9.9.9" });
    const missing = await without.inject({ method: "POST", url: "/api/neustart", headers: auth });
    expect(missing.statusCode).toBe(503);
    expect(missing.json().antwort).toBe(answers.rebootUnavailable);
    const broken = await buildApp({ token: TOKEN, music: new FakeMusic(), reboot: new FileReboot("/gibt-es-nicht/neustart"), version: "9.9.9" });
    const failed = await broken.inject({ method: "POST", url: "/api/neustart", headers: auth });
    expect(failed.statusCode).toBe(500);
    expect(failed.json().antwort).toBe(answers.rebootFailed);
  });

  it("legt den Vermerk für heypi-neustart.path an", async () => {
    const dir = mkdtempSync(join(tmpdir(), "heypi-neustart-"));
    const file = join(dir, "neustart");
    await new FileReboot(file).request();
    expect(existsSync(file)).toBe(true);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });
});

describe("Neustart des Powerline-Adapters", () => {
  class FakePowerline implements PowerlinePort {
    requests = 0;
    current: PowerlineState = { zustand: "bereit" };
    fail = false;
    state(): PowerlineState {
      return this.current;
    }
    async request(): Promise<string> {
      if (this.fail) throw new Error("Vermerk geht nicht");
      this.requests += 1;
      this.current = { zustand: "angefordert", angefordert: "2026-12-25T00:31:05.000Z" };
      return "2026-12-25T00:31:05.000Z";
    }
  }
  const monitorToken = "monitor-0123456789";
  const server = (powerline?: PowerlinePort) =>
    buildApp({ token: TOKEN, monitorToken, music: new FakeMusic(), powerline, reboot: new FileReboot("/gibt-es-nicht/neustart"), version: "9.9.9" });

  it("stößt den Neustart mit dem Hauptschlüssel an und sagt, wann", async () => {
    const powerline = new FakePowerline();
    const app = await server(powerline);
    const response = await app.inject({ method: "POST", url: "/api/powerline", headers: auth });
    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({ verstanden: true, aktion: "powerline", antwort: answers.powerlineRestarting, angefordert: "2026-12-25T00:31:05.000Z" });
    expect(powerline.requests).toBe(1);
  });

  it("nimmt keinen zweiten an, solange einer läuft", async () => {
    const powerline = new FakePowerline();
    const app = await server(powerline);
    await app.inject({ method: "POST", url: "/api/powerline", headers: auth });
    const again = await app.inject({ method: "POST", url: "/api/powerline", headers: auth });
    expect(again.statusCode).toBe(409);
    expect(again.json().antwort).toBe(answers.powerlineBusy);
    powerline.current = { zustand: "laeuft", schritt: "wartet", beginn: "2026-12-25T00:31:05.500Z" };
    expect((await app.inject({ method: "POST", url: "/api/powerline", headers: auth })).statusCode).toBe(409);
    powerline.current = { zustand: "geklappt", beginn: "2026-12-25T00:31:05.500Z", dauer: 8 };
    expect((await app.inject({ method: "POST", url: "/api/powerline", headers: auth })).statusCode).toBe(202);
    expect(powerline.requests).toBe(2);
  });

  it("lässt den Monitor-Schlüssel und Fremde nicht neu starten", async () => {
    const powerline = new FakePowerline();
    const app = await server(powerline);
    expect((await app.inject({ method: "POST", url: "/api/powerline", headers: { authorization: `Bearer ${monitorToken}` } })).statusCode).toBe(403);
    expect((await app.inject({ method: "POST", url: "/api/powerline" })).statusCode).toBe(401);
    expect(powerline.requests).toBe(0);
  });

  it("sagt, wenn er nicht eingerichtet ist oder der Vermerk nicht geht", async () => {
    const missing = await (await server()).inject({ method: "POST", url: "/api/powerline", headers: auth });
    expect(missing.statusCode).toBe(503);
    expect(missing.json().antwort).toBe(answers.powerlineUnavailable);
    const powerline = new FakePowerline();
    powerline.fail = true;
    const failed = await (await server(powerline)).inject({ method: "POST", url: "/api/powerline", headers: auth });
    expect(failed.statusCode).toBe(500);
    expect(failed.json().antwort).toBe(answers.powerlineFailed);
  });

  it("meldet im Status, was sich neu starten lässt und wie der letzte Lauf steht", async () => {
    const powerline = new FakePowerline();
    powerline.current = { zustand: "geklappt", beginn: "2026-12-25T00:31:05.500Z", ende: "2026-12-25T00:31:16.000Z", weg: "kabel", dauer: 8 };
    const app = await server(powerline);
    const status = await app.inject({ method: "GET", url: "/api/status", headers: auth });
    expect(status.json().neustart).toEqual({ pi: true, powerline: powerline.current });
    // Auch der Monitor fragt den Status; den Ausgang darf er sehen, auslösen nicht.
    const monitor = await app.inject({ method: "GET", url: "/api/status?lautstaerke=nein", headers: { authorization: `Bearer ${monitorToken}` } });
    expect(monitor.json().neustart.powerline.zustand).toBe("geklappt");
    // Ohne Musik kommt der Zustand trotzdem.
    const music = new FakeMusic();
    music.failure = new MusicUnavailableError("weg");
    const quiet = await buildApp({ token: TOKEN, music, powerline, version: "9.9.9" });
    expect((await quiet.inject({ method: "GET", url: "/api/status", headers: auth })).json()).toMatchObject({
      musik: { erreichbar: false },
      neustart: { pi: false, powerline: { zustand: "geklappt", dauer: 8 } },
    });
  });
});

describe("FilePowerline", () => {
  const T0 = Date.parse("2026-12-25T00:31:05.000Z");
  const files = () => {
    const dir = mkdtempSync(join(tmpdir(), "heypi-powerline-"));
    return { marker: join(dir, "powerline"), state: join(dir, "stand.json") };
  };

  it("legt den Vermerk nur für HeyPi lesbar an und meldet ihn als angefordert", async () => {
    const { marker, state } = files();
    let now = T0;
    const powerline = new FilePowerline(marker, state, () => now);
    expect(powerline.state()).toEqual({ zustand: "bereit" });
    expect(await powerline.request()).toBe("2026-12-25T00:31:05.000Z");
    expect(statSync(marker).mode & 0o777).toBe(0o600);
    expect(powerline.state()).toEqual({ zustand: "angefordert", angefordert: "2026-12-25T00:31:05.000Z" });
    // Holt der Dienst den Vermerk nicht ab, ist er nicht angelaufen; ein neuer Versuch geht dann wieder.
    now = T0 + PICKUP_MS + 1;
    expect(powerline.state()).toEqual({ zustand: "nicht-gestartet", angefordert: "2026-12-25T00:31:05.000Z" });
  });

  it("überbrückt die Lücke, in der der Dienst den Vermerk schon gelöscht, aber noch nichts geschrieben hat", async () => {
    const { marker, state } = files();
    let now = T0;
    const powerline = new FilePowerline(marker, state, () => now);
    writeFileSync(state, JSON.stringify({ zustand: "geklappt", beginn: "2026-12-24T22:00:00Z", ende: "2026-12-24T22:00:10Z", dauer: 8 }));
    await powerline.request();
    rmSync(marker); // ExecStartPre
    now = T0 + 300;
    // Noch nicht der alte Lauf: sonst nähme ein zweites Gerät gleich noch einen Neustart an (409 bleibt).
    expect(powerline.state()).toEqual({ zustand: "angefordert", angefordert: "2026-12-25T00:31:05.000Z" });
    writeFileSync(state, JSON.stringify({ zustand: "laeuft", schritt: "fragt", beginn: "2026-12-25T00:31:05.400Z" }));
    expect(powerline.state()).toEqual({ zustand: "laeuft", schritt: "fragt", beginn: "2026-12-25T00:31:05.400Z" });
    writeFileSync(state, JSON.stringify({ zustand: "geklappt", beginn: "2026-12-25T00:31:05.400Z", ende: "2026-12-25T00:31:15Z", dauer: 8 }));
    expect(powerline.state()).toMatchObject({ zustand: "geklappt", beginn: "2026-12-25T00:31:05.400Z" });
  });

  it("schreibt der Dienst nach dem Abholen nichts, ist er nicht angelaufen – auch nach einem alten Ergebnis", async () => {
    const { marker, state } = files();
    let now = T0;
    const powerline = new FilePowerline(marker, state, () => now);
    writeFileSync(state, JSON.stringify({ zustand: "geklappt", beginn: "2026-12-24T22:00:00Z", dauer: 8 }));
    await powerline.request();
    rmSync(marker);
    now = T0 + PICKUP_MS + 1;
    expect(powerline.state()).toEqual({ zustand: "nicht-gestartet", angefordert: "2026-12-25T00:31:05.000Z" });
    rmSync(state);
    expect(powerline.state().zustand).toBe("nicht-gestartet");
  });

  it("liest, was der Dienst schreibt, ohne Fremdes", () => {
    const { marker, state } = files();
    const powerline = new FilePowerline(marker, state, () => T0 + 20_000);
    writeFileSync(state, JSON.stringify({ zustand: "laeuft", schritt: "wartet", beginn: "2026-12-25T00:31:06Z", weg: "kabel", adresse: "02:00:5e:10:00:01" }));
    expect(powerline.state()).toEqual({ zustand: "laeuft", schritt: "wartet", beginn: "2026-12-25T00:31:06.000Z", weg: "kabel" });
    writeFileSync(state, JSON.stringify({ zustand: "geklappt", beginn: "2026-12-25T00:31:06Z", ende: "2026-12-25T00:31:16Z", weg: "kabel", dauer: 8, kabel: true }));
    expect(powerline.state()).toMatchObject({ zustand: "geklappt", dauer: 8, kabel: true });
  });

  it("hält einen Lauf, der nicht zu Ende kam, für abgebrochen", () => {
    const { marker, state } = files();
    writeFileSync(state, JSON.stringify({ zustand: "laeuft", schritt: "kabel", beginn: "2026-12-25T00:31:06Z", weg: "wlan" }));
    expect(new FilePowerline(marker, state, () => Date.parse("2026-12-25T00:31:06Z") + STALE_MS).state().zustand).toBe("laeuft");
    expect(new FilePowerline(marker, state, () => Date.parse("2026-12-25T00:31:06Z") + STALE_MS + 1).state()).toEqual({
      zustand: "abgebrochen",
      beginn: "2026-12-25T00:31:06.000Z",
      weg: "wlan",
    });
    writeFileSync(state, JSON.stringify({ zustand: "laeuft" }));
    expect(new FilePowerline(marker, state, () => T0).state().zustand).toBe("abgebrochen");
  });

  it("übersteht Unsinn, eine riesige Datei und einen Vermerk ohne Zeit", () => {
    const { marker, state } = files();
    const powerline = new FilePowerline(marker, state, () => Date.now());
    writeFileSync(state, "{kaputt");
    expect(powerline.state()).toEqual({ zustand: "bereit" });
    writeFileSync(state, JSON.stringify({ zustand: "geklappt", fuell: "x".repeat(70_000) }));
    expect(powerline.state()).toEqual({ zustand: "bereit" });
    mkdirSync(`${state}.ordner`);
    expect(new FilePowerline(marker, `${state}.ordner`).state()).toEqual({ zustand: "bereit" });
    writeFileSync(marker, "");
    expect(powerline.state().zustand).toBe("angefordert");
    rmSync(marker);
    expect(powerline.state()).toEqual({ zustand: "bereit" });
  });
});
