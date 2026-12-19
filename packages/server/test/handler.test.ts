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

describe("Favoriten", () => {
  it("legt das laufende Lied zu den Favoriten und sagt, wenn es schon einer ist", async () => {
    const music = new FakeMusic();
    await say(music, "spiel Bohemian Rhapsody von Queen");
    expect(await say(music, "Lied als Favorit merken")).toEqual({ verstanden: true, aktion: "favorite", antwort: "Bohemian Rhapsody ist jetzt ein Favorit." });
    expect((await music.status()).favorite).toBe(true);
    expect((await say(music, "Das Lied gefällt mir")).antwort).toBe("Bohemian Rhapsody ist schon ein Favorit.");
    // Ein anderes Lied ist (noch) keiner.
    await say(music, "spiel Don't Know Why");
    expect((await music.status()).favorite).toBe(false);
  });

  it("sagt freundlich, wenn kein Lied läuft oder ein Radiosender, ohne Fehler im Journal", async () => {
    const errors: unknown[] = [];
    const music = new FakeMusic();
    const favorite = () => executeCommand({ kind: "favorite" }, { music, onError: (error) => errors.push(error) });
    expect((await favorite()).antwort).toBe("Gerade läuft kein Lied, das ich zu den Favoriten nehmen kann.");
    await say(music, "Spiel Radio Bayern 3");
    expect((await music.status()).favorite).toBeNull();
    expect((await favorite()).antwort).toBe("Bei einem Radiosender kenne ich das einzelne Lied nicht. Favoriten gehen nur mit Liedern.");
    expect(errors).toEqual([]);
  });
});

describe("Wiederholen und Zufall", () => {
  it("wiederholt das Lied und mischt, auch per Sprache", async () => {
    const music = new FakeMusic();
    await say(music, "spiel das Album Come Away with Me");
    expect(await say(music, "Hey Pi, wiederhole das Lied")).toEqual({
      verstanden: true,
      aktion: "repeat",
      antwort: "Wiederholung an: Das Lied läuft in Dauerschleife.",
    });
    expect(music.repeat).toBe("one");
    expect((await say(music, "Wiederholung aus")).antwort).toBe("Wiederholung aus.");
    expect(music.repeat).toBe("off");
    expect(await say(music, "Zufallswiedergabe an")).toEqual({ verstanden: true, aktion: "shuffle", antwort: "Zufallswiedergabe an." });
    expect(music.shuffle).toBe(true);
    expect((await say(music, "der Reihe nach")).antwort).toBe("Zufallswiedergabe aus.");
    expect(music.shuffle).toBe(false);
    expect(music.calls).toEqual(expect.arrayContaining(["repeat one", "repeat off", "shuffle an", "shuffle aus"]));
  });

  it("schließt „Lied wiederholen“ und „endlos weiterspielen“ gegenseitig aus", async () => {
    const music = new FakeMusic();
    await say(music, "spiel das Album Come Away with Me");
    expect(await say(music, "Endlos weiterspielen")).toEqual({
      verstanden: true,
      aktion: "endless",
      antwort: "Endloswiedergabe an: Nach dem letzten Lied geht die Musik weiter.",
    });
    expect({ repeat: music.repeat, endless: music.endless }).toEqual({ repeat: "off", endless: true });
    await say(music, "Lied wiederholen");
    expect({ repeat: music.repeat, endless: music.endless }).toEqual({ repeat: "one", endless: false });
    await say(music, "Endlos weiterspielen");
    expect({ repeat: music.repeat, endless: music.endless }).toEqual({ repeat: "off", endless: true });
    expect((await say(music, "Endlos aus")).antwort).toBe("Endloswiedergabe aus: Nach dem letzten Lied ist Schluss.");
    expect({ repeat: music.repeat, endless: music.endless }).toEqual({ repeat: "off", endless: false });
    // Ausschalten fasst das andere nicht an.
    await say(music, "Lied wiederholen");
    await say(music, "Endlos aus");
    expect(music.repeat).toBe("one");
  });

  it("lässt Endlos-Weiterspielen über neue Musik hinweg an", async () => {
    const music = new FakeMusic();
    await say(music, "Endlos weiterspielen");
    await say(music, "spiel Musik von Queen");
    expect(music.endless).toBe(true);
  });

  it("hört mit dem Wiederholen auf, wenn neue Musik kommt, und lässt das Mischen an", async () => {
    const music = new FakeMusic();
    await say(music, "spiel das Album Come Away with Me");
    await say(music, "Lied wiederholen");
    await say(music, "Zufallswiedergabe an");
    await say(music, "nächstes Lied");
    expect(music.repeat).toBe("one");
    await say(music, "spiel Musik von Queen");
    expect(music.repeat).toBe("off");
    expect(music.shuffle).toBe(true);
  });

  it("erklärt beim Sender, warum es nicht geht, ohne einen Fehler zu melden", async () => {
    const errors: unknown[] = [];
    const music = new FakeMusic();
    await say(music, "spiel Musik von Norah Jones");
    await say(music, "Sender aus diesem Lied");
    const deps = { music, onError: (error: unknown) => errors.push(error) };
    for (const command of [{ kind: "repeat", on: true }, { kind: "shuffle", on: false }] as const) {
      expect((await executeCommand(command, deps)).antwort).toBe("Bei einem Sender geht das nicht: Er sucht die Lieder selbst aus.");
    }
    expect((await executeCommand({ kind: "endless", on: true }, deps)).antwort).toBe("Ein Sender spielt sowieso endlos weiter.");
    expect(errors).toEqual([]);
    // Ein neues Album ist kein Sender mehr: Dann geht es wieder, und das Mischen des Senders ist vorbei.
    await say(music, "spiel das Album Come Away with Me");
    expect((await say(music, "Lied wiederholen")).antwort).toBe("Wiederholung an: Das Lied läuft in Dauerschleife.");
    expect((await music.status()).shuffle).toBe(false);
  });

  it("meldet Fehler der Musikquelle", async () => {
    const errors: unknown[] = [];
    const music = new FakeMusic();
    music.failure = new MusicUnavailableError("weg");
    const result = await executeCommand({ kind: "shuffle", on: true }, { music, onError: (error) => errors.push(error) });
    expect(result.antwort).toBe("Music Assistant antwortet gerade nicht.");
    expect(errors).toHaveLength(1);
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
