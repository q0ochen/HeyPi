import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { answers, type Command, type CountdownSetting } from "@heypi/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { FileCountdown, MemoryCountdown, type CountdownPort } from "../src/countdown";
import { executeCommand } from "../src/handler";
import { FakeMusic } from "../src/music/fake";

const TOKEN = "test-zugang-0123456789abcdef";
const MONITOR_TOKEN = "test-monitor-0123456789abcdef";
const auth = { authorization: `Bearer ${TOKEN}` };
/** 21. Dezember, 12:11:20 – seit 12:00 läuft der Countdown bis zum 4. Januar, 12:00. */
const NOW = Date.parse("2026-12-21T12:11:20+01:00");
const END = "2027-01-04T11:00:00.000Z";
const LEFT = "Noch 335 Stunden, also 13 Tage, 23 Stunden und 48 Minuten – bis Montag, 4. Januar, 12:00 Uhr.";

async function server(countdown: CountdownPort | null = new MemoryCountdown()) {
  return buildApp({ token: TOKEN, monitorToken: MONITOR_TOKEN, music: new FakeMusic(), countdown: countdown ?? undefined, now: () => NOW, version: "9.9.9" });
}

/** Kennt einen Countdown, kann aber nicht speichern (Platte voll, Ordner fehlt). */
class BrokenCountdown implements CountdownPort {
  get(): CountdownSetting {
    return { ende: END, titel: null, an: true };
  }

  async set(): Promise<void> {
    throw new Error("Platte voll");
  }
}

describe("Countdown stellen (PUT /api/countdown)", () => {
  it("stellt ihn, meldet ihn im Status, blendet ihn aus und wieder ein", async () => {
    const app = await server();
    const put = (payload: object) => app.inject({ method: "PUT", url: "/api/countdown", headers: auth, payload });
    const status = async () => (await app.inject({ method: "GET", url: "/api/status", headers: auth })).json().countdown;

    const set = await put({ an: true, ende: "2027-01-04T12:00:00+01:00", titel: "  " });
    expect(set.statusCode).toBe(200);
    expect(set.json()).toEqual({
      verstanden: true,
      aktion: "countdown",
      antwort: `Countdown eingeblendet. ${LEFT}`,
      countdown: { ende: END, titel: null, an: true },
    });
    expect(await status()).toEqual({ ende: END, titel: null, an: true });

    const hidden = await put({ an: false });
    expect(hidden.json()).toMatchObject({ antwort: answers.countdownHidden, countdown: { ende: END, titel: null, an: false } });
    expect(await status()).toEqual({ ende: END, titel: null, an: false });

    const again = await put({ an: true, titel: "Ferien" });
    expect(again.json()).toMatchObject({ antwort: `Countdown eingeblendet. Countdown „Ferien“: noch 335 Stunden, also 13 Tage, 23 Stunden und 48 Minuten – bis Montag, 4. Januar, 12:00 Uhr.` });
    expect(await status()).toEqual({ ende: END, titel: "Ferien", an: true });
  });

  it("lehnt ein Ende in der Vergangenheit, zu weit voraus und Unlesbares ab", async () => {
    const app = await server();
    const put = (payload: object) => app.inject({ method: "PUT", url: "/api/countdown", headers: auth, payload });
    const past = await put({ an: true, ende: "2026-12-21T12:00:00+01:00" });
    expect(past.statusCode).toBe(400);
    expect(past.json().antwort).toBe(answers.countdownInPast);
    const far = await put({ an: true, ende: "2040-01-01T00:00:00Z" });
    expect(far.json().antwort).toBe(answers.countdownTooFar);
    for (const payload of [{ an: true, ende: "morgen" }, { ende: END }, { an: "ja", ende: END }, { an: true, titel: 3 }, { an: true, ende: "x".repeat(41) }]) {
      const bad = await put(payload);
      expect(bad.statusCode).toBe(400);
      expect(typeof bad.json().antwort).toBe("string");
    }
    expect((await app.inject({ method: "GET", url: "/api/status", headers: auth })).json().countdown).toBeNull();
  });

  it("kürzt und säubert den Namen", async () => {
    const app = await server();
    const response = await app.inject({ method: "PUT", url: "/api/countdown", headers: auth, payload: { an: true, ende: END, titel: `Weih\u0007nachten ${"x".repeat(60)}` } });
    expect(response.json().countdown.titel).toBe(`Weih nachten ${"x".repeat(27)}`);
  });

  it("braucht zum Einblenden ein Ende; Ausblenden geht immer", async () => {
    const app = await server();
    const show = await app.inject({ method: "PUT", url: "/api/countdown", headers: auth, payload: { an: true } });
    expect(show.statusCode).toBe(400);
    expect(show.json().antwort).toBe(answers.countdownNone);
    const hide = await app.inject({ method: "PUT", url: "/api/countdown", headers: auth, payload: { an: false } });
    expect(hide.json()).toEqual({ verstanden: true, aktion: "countdown", antwort: answers.countdownHidden, countdown: null });
  });

  it("lässt den Monitor-Schlüssel den Countdown sehen, aber nicht stellen", async () => {
    const countdown = new MemoryCountdown({ ende: END, titel: null, an: true });
    const app = await server(countdown);
    const monitor = { authorization: `Bearer ${MONITOR_TOKEN}` };
    const put = await app.inject({ method: "PUT", url: "/api/countdown", headers: monitor, payload: { an: false } });
    expect(put.statusCode).toBe(403);
    const stranger = await app.inject({ method: "PUT", url: "/api/countdown", payload: { an: false } });
    expect(stranger.statusCode).toBe(401);
    expect(countdown.get()?.an).toBe(true);
    const status = await app.inject({ method: "GET", url: "/api/status?lautstaerke=nein", headers: monitor });
    expect(status.json().countdown).toEqual({ ende: END, titel: null, an: true });
  });

  it("sagt, wenn er nicht eingerichtet ist oder sich nicht speichern lässt", async () => {
    const without = await server(null);
    const missing = await without.inject({ method: "PUT", url: "/api/countdown", headers: auth, payload: { an: false } });
    expect(missing.statusCode).toBe(503);
    expect(missing.json().antwort).toBe(answers.countdownFailed);
    const broken = await server(new BrokenCountdown());
    const failed = await broken.inject({ method: "PUT", url: "/api/countdown", headers: auth, payload: { an: true, ende: END } });
    expect(failed.statusCode).toBe(500);
    expect(failed.json().antwort).toBe(answers.countdownFailed);
  });
});

describe("Countdown per Sprache", () => {
  it("sagt, wie lange noch, blendet aus und wieder ein – auch mit dem Monitor-Schlüssel", async () => {
    const countdown = new MemoryCountdown({ ende: END, titel: null, an: true });
    const app = await server(countdown);
    const say = async (text: string, token = TOKEN) =>
      (await app.inject({ method: "POST", url: "/api/befehl", headers: { authorization: `Bearer ${token}` }, payload: { text } })).json();
    expect(await say("Hey Pi, wie lange noch?")).toMatchObject({ verstanden: true, aktion: "countdown", antwort: LEFT });
    expect(await say("Countdown aus")).toMatchObject({ antwort: answers.countdownHidden });
    expect(countdown.get()?.an).toBe(false);
    // Ausgeblendet läuft er weiter: Die Frage bekommt trotzdem eine Antwort.
    expect(await say("Wie viele Stunden noch?")).toMatchObject({ antwort: LEFT });
    expect(await say("Countdown an", MONITOR_TOKEN)).toMatchObject({ antwort: `Countdown eingeblendet. ${LEFT}` });
    expect(countdown.get()?.an).toBe(true);
  });

  it("sagt ohne Countdown, wo man ihn stellt", async () => {
    const app = await server();
    const say = async (text: string) => (await app.inject({ method: "POST", url: "/api/befehl", headers: auth, payload: { text } })).json().antwort;
    expect(await say("Wie lange noch?")).toBe(answers.countdownNone);
    expect(await say("Countdown an")).toBe(answers.countdownNone);
    expect(await say("Countdown aus")).toBe(answers.countdownHidden);
  });

  it("sagt nach dem Ende, seit wann er abgelaufen ist", async () => {
    const countdown = new MemoryCountdown({ ende: END, titel: "Ferien", an: true });
    const command: Command = { kind: "countdown", action: "ask" };
    const result = await executeCommand(command, { music: new FakeMusic(), countdown, now: () => Date.parse(END) + 3_600_000 });
    expect(result.antwort).toBe("Der Countdown „Ferien“ ist abgelaufen – seit heute, 12:00 Uhr.");
  });

  it("meldet, wenn sich das Ausblenden nicht speichern lässt", async () => {
    const errors: unknown[] = [];
    const countdown = new BrokenCountdown();
    const result = await executeCommand({ kind: "countdown", action: "hide" }, { music: new FakeMusic(), countdown, onError: (error) => errors.push(error) });
    expect(result.antwort).toBe(answers.countdownFailed);
    expect(errors).toHaveLength(1);
  });
});

describe("Countdown in einer Datei", () => {
  const folder = () => mkdtempSync(join(tmpdir(), "heypi-countdown-"));

  it("übersteht einen Neustart, ist nur für HeyPi lesbar und lässt nichts Halbes liegen", async () => {
    const dir = folder();
    const file = join(dir, "countdown.json");
    const first = new FileCountdown(file);
    expect(first.get()).toBeNull();
    await first.set({ ende: END, titel: "Ferien", an: true });
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readdirSync(dir)).toEqual(["countdown.json"]);
    expect(new FileCountdown(file).get()).toEqual({ ende: END, titel: "Ferien", an: true });
  });

  it("schreibt gleichzeitige Änderungen nacheinander; die letzte gilt", async () => {
    const file = join(folder(), "countdown.json");
    const store = new FileCountdown(file);
    await Promise.all([store.set({ ende: END, titel: "a", an: true }), store.set({ ende: END, titel: "b", an: false })]);
    expect(store.get()).toEqual({ ende: END, titel: "b", an: false });
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ ende: END, titel: "b", an: false });
  });

  it("nimmt eine kaputte Datei als nicht gestellt und meldet das", () => {
    const file = join(folder(), "countdown.json");
    writeFileSync(file, "{kaputt");
    const warnings: string[] = [];
    expect(new FileCountdown(file, (message) => warnings.push(message)).get()).toBeNull();
    expect(warnings).toEqual(["Countdown-Datei ist unbrauchbar; der Countdown gilt als nicht gestellt."]);
    // Fehlt sie nur, ist das kein Fehler.
    const quiet: string[] = [];
    expect(new FileCountdown(join(folder(), "fehlt.json"), (message) => quiet.push(message)).get()).toBeNull();
    expect(quiet).toEqual([]);
  });
});

describe("Countdown-Datei aus der Umgebung", () => {
  const base = { HEYPI_TOKEN: TOKEN };

  it("nimmt den Zustandsordner, den systemd nennt, oder eine eigene Datei", () => {
    expect(loadConfig(base).countdownFile).toBeNull();
    expect(loadConfig({ ...base, STATE_DIRECTORY: "/var/lib/heypi/zustand" }).countdownFile).toBe("/var/lib/heypi/zustand/countdown.json");
    expect(loadConfig({ ...base, STATE_DIRECTORY: "/var/lib/heypi/zustand/:/var/lib/anderes" }).countdownFile).toBe("/var/lib/heypi/zustand/countdown.json");
    expect(loadConfig({ ...base, STATE_DIRECTORY: "/x", HEYPI_COUNTDOWN_DATEI: "/tmp/c.json" }).countdownFile).toBe("/tmp/c.json");
    expect(() => loadConfig({ ...base, HEYPI_COUNTDOWN_DATEI: "c.json" })).toThrow("HEYPI_COUNTDOWN_DATEI ist kein absoluter Pfad");
  });
});
