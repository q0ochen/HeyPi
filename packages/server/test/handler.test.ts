import { parseCommand } from "@heypi/core";
import { describe, expect, it } from "vitest";
import { executeCommand } from "../src/handler";
import { FakeMusic } from "../src/music/fake";
import { MusicAuthError, MusicCommandError, MusicNotSetUpError, MusicUnavailableError, PlayerNotFoundError } from "../src/music/port";

async function say(music: FakeMusic, text: string) {
  return executeCommand(parseCommand(text), { music });
}

describe("Sender aus dem laufenden Titel", () => {
  it("macht aus dem Lied, das läuft, einen Sender und stellt Music Assistant auf 100 %", async () => {
    const music = new FakeMusic();
    await say(music, "spiel Musik von Norah Jones");
    music.volume = 40;
    const result = await executeCommand(parseCommand("Sender aus diesem Lied"), { music, fullMusicVolume: true });
    expect(result).toEqual({ verstanden: true, aktion: "station", antwort: "Ich spiele einen Sender zu Don't Know Why von Norah Jones." });
    expect(music.calls).toContain("station");
    expect(music.current?.uri).toBe("radio_playlist://playlist/fake://track/dont-know-why");
    expect(music.volume).toBe(100);
  });

  it("sagt freundlich, wenn kein Lied läuft oder ein Radiosender", async () => {
    const errors: unknown[] = [];
    const music = new FakeMusic();
    const station = () => executeCommand({ kind: "station" }, { music, onError: (error) => errors.push(error) });
    expect((await station()).antwort).toBe("Gerade läuft kein Lied, aus dem ich einen Sender machen kann.");
    await say(music, "Spiel Radio Bayern 3");
    expect((await station()).antwort).toBe("Aus einem Radiosender kann ich keinen eigenen Sender machen. Das geht nur mit einem Lied.");
    expect(errors).toEqual([]);
  });
});

describe("Befehle ausführen", () => {
  it("spielt einen Künstler und sagt, was läuft", async () => {
    const music = new FakeMusic();
    const result = await say(music, "Hey Pi, spiel Musik von Nora Jones");
    expect(result).toEqual({
      verstanden: true,
      aktion: "play",
      antwort: "Ich spiele Musik von Norah Jones.",
      gespielt: { art: "artist", name: "Norah Jones", kuenstler: [] },
    });
    expect(music.calls).toContain("play fake://artist/norah-jones");
    expect((await say(music, "Was läuft gerade?")).antwort).toBe("Gerade läuft Don't Know Why von Norah Jones.");
  });

  it("wählt bei „Titel von Künstler“ die richtige Fassung", async () => {
    const music = new FakeMusic();
    const result = await say(music, "spiel Hallelujah von Leonard Cohen");
    expect(result.antwort).toBe("Ich spiele Hallelujah von Leonard Cohen.");
    expect(music.current?.uri).toBe("fake://track/hallelujah-cohen");
  });

  it("findet Alben, Playlists und Sender", async () => {
    const music = new FakeMusic();
    expect((await say(music, "Spiel das Album Come Away with Me")).antwort).toBe("Ich spiele das Album Come Away with Me (Remastered) von Norah Jones.");
    expect((await say(music, "spiel meine Playlist Sport")).antwort).toBe("Ich spiele die Playlist Sport.");
    expect((await say(music, "Spiel Radio Bayern drei")).antwort).toBe("Ich spiele BAYERN 3.");
    expect(music.calls).toContain("search Bayern 3");
  });

  it("findet „Die Toten Hosen“ auch ohne Artikel", async () => {
    const music = new FakeMusic();
    expect((await say(music, "spiel Lieder von den Toten Hosen")).antwort).toBe("Ich spiele Musik von Die Toten Hosen.");
  });

  it("sagt, wenn nichts gefunden wurde, und fragt nach, wenn nichts genannt wurde", async () => {
    const music = new FakeMusic();
    expect((await say(music, "Spiel Xylophonorchester Wuppertal")).antwort).toBe("Dazu habe ich nichts gefunden: Xylophonorchester Wuppertal.");
    expect((await say(music, "Spiel Radio")).antwort).toBe("Welchen Sender soll ich spielen?");
    expect(music.calls.some((call) => call.startsWith("play"))).toBe(false);
  });

  it("steuert die Wiedergabe", async () => {
    const music = new FakeMusic();
    expect((await say(music, "weiter")).antwort).toMatch(/^Gerade ist nichts in der Warteschlange/);
    expect((await say(music, "Pause")).antwort).toBe("Gerade läuft nichts.");
    expect((await say(music, "nächstes Lied")).antwort).toBe("Gerade läuft nichts.");
    await say(music, "spiel Queen");
    expect((await say(music, "Pause")).antwort).toBe("Pause.");
    expect(music.state).toBe("paused");
    expect((await say(music, "weiter")).antwort).toBe("Weiter geht's.");
    expect((await say(music, "nächstes Lied")).antwort).toBe("Nächstes Lied.");
    expect((await say(music, "zurück")).antwort).toBe("Zurück zum vorigen Lied.");
    expect((await say(music, "Stopp")).antwort).toBe("Musik ist aus.");
    expect(music.state).toBe("idle");
  });

  it("ändert die Lautstärke in Zehnerschritten", async () => {
    const music = new FakeMusic();
    music.volume = 37;
    expect((await say(music, "lauter")).antwort).toBe("Lautstärke 40 Prozent.");
    expect((await say(music, "lauter")).antwort).toBe("Lautstärke 50 Prozent.");
    expect((await say(music, "leiser")).antwort).toBe("Lautstärke 40 Prozent.");
    expect((await say(music, "Lautstärke auf fünfundachtzig Prozent")).antwort).toBe("Lautstärke 85 Prozent.");
    expect(music.volume).toBe(85);
    music.volume = 100;
    expect((await say(music, "lauter")).antwort).toBe("Lautstärke 100 Prozent.");
    music.volume = 3;
    expect((await say(music, "leiser")).antwort).toBe("Lautstärke 0 Prozent.");
  });

  it("antwortet auf Unverstandenes und Hilfe", async () => {
    const music = new FakeMusic();
    const unknown = await say(music, "Wie wird das Wetter?");
    expect(unknown.verstanden).toBe(false);
    expect(unknown.antwort).toContain("„Wie wird das Wetter“");
    expect((await say(music, "Hilfe")).antwort).toMatch(/^Ich kann Musik spielen/);
    expect(music.calls).toEqual([]);
  });

  it.each([
    [new MusicUnavailableError("weg"), "Music Assistant antwortet gerade nicht."],
    [new MusicAuthError("nein"), "Music Assistant lässt mich nicht rein. Der Zugangsschlüssel stimmt wohl nicht mehr."],
    [new MusicNotSetUpError("leer"), "Music Assistant ist noch nicht eingerichtet. Lege dort zuerst das Konto an."],
    [new PlayerNotFoundError("1337-Pi", []), "Ich finde den Lautsprecher 1337-Pi nicht in Music Assistant."],
    [new MusicCommandError("player_queues/pause", 999, "kaputt"), "Das hat nicht geklappt, Music Assistant hat einen Fehler gemeldet."],
  ])("übersetzt %s in einen Satz", async (error, answer) => {
    const music = new FakeMusic();
    music.failure = error;
    const reported: unknown[] = [];
    const result = await executeCommand(parseCommand("spiel Queen"), { music, onError: (failure) => reported.push(failure) });
    expect(result).toEqual({ verstanden: true, aktion: "play", antwort: answer });
    expect(reported).toEqual([error]);
  });
});
