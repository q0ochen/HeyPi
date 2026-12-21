import { describe, expect, it } from "vitest";
import type { Command, MediaKind, PlayCommand } from "../src/commands";
import { parseCandidates, parseCommand } from "../src/parse";

function asPlay(command: Command): PlayCommand {
  expect(command.kind).toBe("play");
  return command as PlayCommand;
}

describe("Musik spielen", () => {
  const cases: [string, MediaKind | null, string][] = [
    ["Spiel Musik von Norah Jones", "artist", "Norah Jones"],
    ["Hey Pi, spiel Musik von Norah Jones", "artist", "Norah Jones"],
    ["hey pi spiel mal was von Queen", "artist", "Queen"],
    ["HeyPi spiele Lieder von den Toten Hosen", "artist", "Toten Hosen"],
    ["Pi, spiel bitte Musik von AnnenMayKantereit.", "artist", "AnnenMayKantereit"],
    ["Musik von Seeed", "artist", "Seeed"],
    ["Spiel das Album Come Away with Me", "album", "Come Away with Me"],
    ["spiel meine Playlist Sport", "playlist", "Sport"],
    ["Spiel Radio Bayern 3", "radio", "Bayern 3"],
    ["spiel den Sender Deutschlandfunk", "radio", "Deutschlandfunk"],
    ["Radio Bamberg", "radio", "Bamberg"],
    ["Spiel das Lied Hallelujah", "track", "Hallelujah"],
    ["Spiel Norah Jones", null, "Norah Jones"],
    ["spiel Hallelujah von Leonard Cohen", null, "Hallelujah von Leonard Cohen"],
    ["Spiel Norah Jones ab", null, "Norah Jones"],
  ];
  it.each(cases)("„%s“ → %s „%s“", (text, kind, query) => {
    const command = asPlay(parseCommand(text));
    expect(command.mediaKind).toBe(kind);
    expect(command.query).toBe(query);
  });

  it("formuliert Bitten um: kannst du … spielen, ich will … hören, mach … an, leg … auf", () => {
    expect(asPlay(parseCommand("Hey Pi, kannst du bitte Norah Jones spielen?")).query).toBe("Norah Jones");
    expect(asPlay(parseCommand("Ich möchte Radio Bayern 3 hören")).mediaKind).toBe("radio");
    expect(asPlay(parseCommand("Ich würde gerne Queen hören")).query).toBe("Queen");
    expect(asPlay(parseCommand("Mach mal Seeed an")).query).toBe("Seeed");
    const lay = asPlay(parseCommand("Leg mal was von Queen auf"));
    expect(lay.mediaKind).toBe("artist");
    expect(lay.query).toBe("Queen");
  });

  it("liest „Titel von Künstler“ auf jede mögliche Art", () => {
    const command = asPlay(parseCommand("Spiel Bolero von Herbert von Karajan"));
    expect(command.readings).toEqual([
      { title: "Bolero von Herbert von Karajan", artist: null },
      { title: "Bolero", artist: "Herbert von Karajan" },
      { title: "Bolero von Herbert", artist: "Karajan" },
    ]);
    expect(command.searches).toEqual(["Bolero Herbert Karajan", "Bolero", "Bolero von Herbert von Karajan"]);
  });

  it("lässt beim Suchen „von“ samt Artikel weg", () => {
    expect(asPlay(parseCommand("spiele das Lied Yesterday von den Beatles")).searches).toEqual(["Yesterday Beatles", "Yesterday", "Yesterday von den Beatles"]);
  });

  it("überhört Unbestimmtes am Anfang", () => {
    expect(asPlay(parseCommand("spiel mal ein bisschen Jazz")).query).toBe("Jazz");
    expect(asPlay(parseCommand("Spiel etwas Musik von Queen"))).toMatchObject({ mediaKind: "artist", query: "Queen" });
    expect(parseCommand("spiel etwas")).toEqual({ kind: "resume" });
    expect(parseCommand("spiel was anderes")).toEqual({ kind: "next" });
  });

  it("sucht beim Radio auch mit dem Wort Radio und mit Ziffern", () => {
    const bamberg = asPlay(parseCommand("spiel Radio Bamberg"));
    expect(bamberg.searches).toEqual(["Bamberg", "Radio Bamberg"]);
    expect(bamberg.readings).toEqual([
      { title: "Bamberg", artist: null },
      { title: "Radio Bamberg", artist: null },
    ]);
    const bayern = asPlay(parseCommand("Spiel Radio Bayern drei"));
    expect(bayern.query).toBe("Bayern drei");
    expect(bayern.searches).toEqual(["Bayern 3", "Bayern drei", "Radio Bayern 3", "Radio Bayern drei"]);
    expect(bayern.readings).toContainEqual({ title: "Bayern 3", artist: null });
    expect(asPlay(parseCommand("spiel Radio eins")).searches).toEqual(["eins", "Radio 1", "Radio eins"]);
  });

  it("probiert bei Titeln auch Ziffern, lässt aber Artikel stehen", () => {
    expect(asPlay(parseCommand("Spiel neunundneunzig Luftballons")).searches).toEqual(["neunundneunzig Luftballons", "99 Luftballons"]);
    expect(asPlay(parseCommand("Spiel eine Nacht in Venedig")).searches).toEqual(["eine Nacht in Venedig"]);
  });

  it("fragt nach, wenn nur die Art genannt ist", () => {
    const command = asPlay(parseCommand("Spiel Radio"));
    expect(command.query).toBe("");
    expect(command.searches).toEqual([]);
  });
});

describe("Steuerung", () => {
  const cases: [string, Command][] = [
    ["Pause", { kind: "pause" }],
    ["Hey Pi, Pause bitte", { kind: "pause" }],
    ["halt", { kind: "pause" }],
    ["Stopp", { kind: "stop" }],
    ["Mach die Musik aus", { kind: "stop" }],
    ["Musik aus", { kind: "stop" }],
    ["hör auf", { kind: "stop" }],
    ["weiter", { kind: "resume" }],
    ["Spiel weiter", { kind: "resume" }],
    ["Spiel Musik", { kind: "resume" }],
    ["Musik an", { kind: "resume" }],
    ["Mach Musik an", { kind: "resume" }],
    ["Musik", { kind: "resume" }],
    ["Nächstes Lied", { kind: "next" }],
    ["Spiel das nächste Lied", { kind: "next" }],
    ["weiter zum nächsten Song", { kind: "next" }],
    ["überspringen", { kind: "next" }],
    ["zurück", { kind: "previous" }],
    ["das vorherige Lied", { kind: "previous" }],
    ["lauter", { kind: "volumeUp" }],
    ["Mach etwas lauter", { kind: "volumeUp" }],
    ["leiser bitte", { kind: "volumeDown" }],
    ["Lautstärke runter", { kind: "volumeDown" }],
    ["Lautstärke auf 30 Prozent", { kind: "volumeSet", percent: 30 }],
    ["Lautstärke 45", { kind: "volumeSet", percent: 45 }],
    ["Lautstärke dreißig Prozent", { kind: "volumeSet", percent: 30 }],
    ["Lautstärke fünf und zwanzig", { kind: "volumeSet", percent: 25 }],
    ["Stell die Lautstärke ein bisschen höher", { kind: "volumeUp" }],
    ["Was läuft gerade?", { kind: "nowPlaying" }],
    ["Was ist das für ein Lied?", { kind: "nowPlaying" }],
    ["Wer singt das?", { kind: "nowPlaying" }],
    ["Welcher Sender ist das?", { kind: "nowPlaying" }],
    ["Hilfe", { kind: "help" }],
    ["Hey Pi, hilf mir", { kind: "help" }],
    ["Halt die Musik an", { kind: "pause" }],
    ["HP, Pause", { kind: "pause" }],
    ["Hey Pi, nächster Song", { kind: "next" }],
    ["Wie heißt der Song?", { kind: "nowPlaying" }],
    ["Hey Pi, mach die Musik an", { kind: "resume" }],
    ["Hey Pi, Musik stoppen", { kind: "stop" }],
    ["Ruhe", { kind: "stop" }],
    ["Was kannst du?", { kind: "help" }],
  ];
  it.each(cases)("„%s“", (text, expected) => {
    expect(parseCommand(text)).toEqual(expected);
  });
});

describe("Sender aus dem laufenden Titel", () => {
  it.each([
    "Sender aus diesem Lied",
    "Hey Pi, mach einen Sender aus diesem Lied",
    "Erstelle einen Sender",
    "Sender erstellen",
    "mach mir einen Sender daraus",
    "Radio zu diesem Song",
    "Starte einen Sender aus dem Titel",
    "Kannst du einen Sender zu dem Stück machen?",
    "Spiel was Ähnliches",
    "spiel ähnliche Musik bitte",
    "Ähnliche Lieder",
  ])("„%s“", (text) => {
    expect(parseCommand(text)).toEqual({ kind: "station" });
  });

  it("verwechselt ihn nicht mit einem Sender, Lied oder Künstler mit Namen", () => {
    expect(asPlay(parseCommand("Spiel Radio Bayern 3"))).toMatchObject({ mediaKind: "radio", query: "Bayern 3" });
    expect(asPlay(parseCommand("spiel den Sender Deutschlandfunk"))).toMatchObject({ mediaKind: "radio", query: "Deutschlandfunk" });
    expect(asPlay(parseCommand("Mach Radio Bayern 3 an"))).toMatchObject({ mediaKind: "radio", query: "Bayern 3" });
    expect(asPlay(parseCommand("spiel das Lied Radio Ga Ga"))).toMatchObject({ mediaKind: "track", query: "Radio Ga Ga" });
    expect(parseCommand("Starte Radio Bayern 3").kind).not.toBe("station");
    expect(parseCommand("spiel ähnliche Musik wie Norah Jones").kind).not.toBe("station");
    expect(parseCommand("Welcher Sender ist das?")).toEqual({ kind: "nowPlaying" });
  });
});

describe("Wiederholen und Zufall", () => {
  const cases: [string, Command][] = [
    ["Lied wiederholen", { kind: "repeat", on: true }],
    ["Hey Pi, wiederhole das Lied", { kind: "repeat", on: true }],
    ["Wiederholung an", { kind: "repeat", on: true }],
    ["Wiederholen", { kind: "repeat", on: true }],
    ["Schalte die Wiederholung ein", { kind: "repeat", on: true }],
    ["Mach die Wiederholung an", { kind: "repeat", on: true }],
    ["Kannst du dieses Lied wiederholen?", { kind: "repeat", on: true }],
    ["Dauerschleife", { kind: "repeat", on: true }],
    ["Das Lied auf Repeat", { kind: "repeat", on: true }],
    ["Spiel das Lied in Dauerschleife", { kind: "repeat", on: true }],
    ["Spiel es immer wieder", { kind: "repeat", on: true }],
    ["Lass das Lied in Endlosschleife laufen", { kind: "repeat", on: true }],
    ["Ich will das Lied in Dauerschleife hören", { kind: "repeat", on: true }],
    ["Wiederholung aus", { kind: "repeat", on: false }],
    ["Hey Pi, Wiederholung aus bitte", { kind: "repeat", on: false }],
    ["Nicht mehr wiederholen", { kind: "repeat", on: false }],
    ["Keine Wiederholung", { kind: "repeat", on: false }],
    ["Hör auf zu wiederholen", { kind: "repeat", on: false }],
    ["Stell die Wiederholung ab", { kind: "repeat", on: false }],
    ["Wiederholung beenden", { kind: "repeat", on: false }],
    ["Endlosschleife aus", { kind: "repeat", on: false }],
    ["Repeat aus", { kind: "repeat", on: false }],
    ["Zufallswiedergabe an", { kind: "shuffle", on: true }],
    ["Zufallswiedergabe", { kind: "shuffle", on: true }],
    ["Zufalls Wiedergabe ein", { kind: "shuffle", on: true }],
    ["Hey Pi, mischen", { kind: "shuffle", on: true }],
    ["Misch die Lieder", { kind: "shuffle", on: true }],
    ["Shuffle an", { kind: "shuffle", on: true }],
    ["Mach Shuffle an", { kind: "shuffle", on: true }],
    ["Spiel zufällig", { kind: "shuffle", on: true }],
    ["Spiel die Lieder durcheinander", { kind: "shuffle", on: true }],
    ["Spiel in zufälliger Reihenfolge", { kind: "shuffle", on: true }],
    ["Kannst du die Playlist gemischt abspielen?", { kind: "shuffle", on: true }],
    ["Zufallswiedergabe aus", { kind: "shuffle", on: false }],
    ["Schalte die Zufallswiedergabe aus", { kind: "shuffle", on: false }],
    ["Nicht mehr mischen", { kind: "shuffle", on: false }],
    ["Zufall aus", { kind: "shuffle", on: false }],
    ["Shuffle aus", { kind: "shuffle", on: false }],
    ["Der Reihe nach", { kind: "shuffle", on: false }],
    ["Spiel wieder der Reihe nach", { kind: "shuffle", on: false }],
    ["In der normalen Reihenfolge", { kind: "shuffle", on: false }],
    ["Endlos weiterspielen", { kind: "endless", on: true }],
    ["Hey Pi, endlos", { kind: "endless", on: true }],
    ["Endloswiedergabe an", { kind: "endless", on: true }],
    ["Unendliche Wiedergabe", { kind: "endless", on: true }],
    ["Spiel endlos weiter", { kind: "endless", on: true }],
    ["Lass die Musik endlos laufen", { kind: "endless", on: true }],
    ["Mach den Endlosmodus an", { kind: "endless", on: true }],
    ["Don't stop the music", { kind: "endless", on: true }],
    ["Autoplay an", { kind: "endless", on: true }],
    ["Endlos aus", { kind: "endless", on: false }],
    ["Nicht mehr endlos weiterspielen", { kind: "endless", on: false }],
    ["Schalte die Endloswiedergabe aus", { kind: "endless", on: false }],
    ["Don't stop the music aus", { kind: "endless", on: false }],
    ["Endlos Schleife", { kind: "repeat", on: true }],
  ];
  it.each(cases)("„%s“", (text, expected) => {
    expect(parseCommand(text)).toEqual(expected);
  });

  it("verwechselt Schalter nicht mit Liedern, Stopp oder „nochmal“", () => {
    expect(asPlay(parseCommand("Spiel Endlosschleife"))).toMatchObject({ mediaKind: null, query: "Endlosschleife" });
    expect(asPlay(parseCommand("spiel das Lied Endlosschleife"))).toMatchObject({ mediaKind: "track", query: "Endlosschleife" });
    expect(asPlay(parseCommand("Spiel Shuffle"))).toMatchObject({ query: "Shuffle" });
    expect(asPlay(parseCommand("Spiel Repeat"))).toMatchObject({ query: "Repeat" });
    expect(parseCommand("Musik aus")).toEqual({ kind: "stop" });
    expect(parseCommand("beenden")).toEqual({ kind: "stop" });
    expect(parseCommand("das Lied nochmal")).toEqual({ kind: "previous" });
    expect(parseCommand("Spiel das Lied nochmal")).toEqual({ kind: "previous" });
    expect(parseCommand("Wiederholung an und Zufall aus").kind).toBe("unknown");
    expect(asPlay(parseCommand("Spiel Endlos"))).toMatchObject({ mediaKind: null, query: "Endlos" });
    expect(parseCommand("weiterspielen")).toEqual({ kind: "resume" });
    expect(parseCommand("Endlosschleife")).toEqual({ kind: "repeat", on: true });
  });
});

describe("Favoriten", () => {
  it.each([
    "Lied als Favorit merken",
    "Hey Pi, Lied als Favorit merken",
    "Favorit",
    "Als Favorit markieren",
    "Füge das Lied zu meinen Favoriten hinzu",
    "Füg den Song zu den Favoriten hinzu",
    "Zu den Favoriten hinzufügen bitte",
    "Mach das zum Favoriten",
    "Nimm das Lied in meine Favoriten",
    "Das ist mein neues Lieblingslied",
    "Das Lied gefällt mir",
    "Gefällt mir sehr gut",
    "Dieses Lied mag ich",
    "Ich mag diesen Song",
    "Merk dir das Lied",
    "Daumen hoch",
  ])("„%s“", (text) => {
    expect(parseCommand(text)).toEqual({ kind: "favorite" });
  });

  it("lässt Musikwünsche und Fragen in Ruhe", () => {
    expect(asPlay(parseCommand("Spiel meine Favoriten"))).toMatchObject({ query: "meine Favoriten" });
    expect(asPlay(parseCommand("Spiel das Lied Favorit"))).toMatchObject({ mediaKind: "track", query: "Favorit" });
    expect(parseCommand("Ist das ein Favorit?").kind).toBe("unknown");
    expect(parseCommand("Favorit entfernen").kind).toBe("unknown");
    expect(parseCommand("Das gefällt mir nicht").kind).toBe("unknown");
  });
});

describe("Countdown", () => {
  it.each([
    ["Wie lange noch?", "ask"],
    ["Hey Pi, wie lange noch", "ask"],
    ["Hey Pie wie lange dauert es noch", "ask"],
    ["Wie lange läuft der Countdown noch?", "ask"],
    ["Wie viele Stunden noch?", "ask"],
    ["Wie viele Tage sind es noch", "ask"],
    ["Wieviel Zeit ist noch?", "ask"],
    ["Countdown", "ask"],
    ["Wie steht der Countdown?", "ask"],
    ["Was sagt der Timer?", "ask"],
    ["Count down", "ask"],
    ["Countdown aus", "hide"],
    ["Countdown ausblenden", "hide"],
    ["Blende den Countdown aus", "hide"],
    ["Mach den Countdown aus bitte", "hide"],
    ["Schalte den Timer aus", "hide"],
    ["Countdown weg", "hide"],
    ["Kein Countdown mehr", "hide"],
    ["Countdown nicht mehr anzeigen", "hide"],
    ["Count down aus", "hide"],
    ["Countdown an", "show"],
    ["Countdown einblenden", "show"],
    ["Blende den Countdown wieder ein", "show"],
    ["Mach den Countdown an", "show"],
    ["Zeig mir den Countdown", "show"],
    ["Timer an", "show"],
  ])("„%s“ → %s", (text, action) => {
    expect(parseCommand(text)).toEqual({ kind: "countdown", action });
  });

  it("verwechselt ihn nicht mit Musik, Stopp oder einem Küchentimer", () => {
    expect(parseCommand("Musik aus")).toEqual({ kind: "stop" });
    expect(parseCommand("Wie lange läuft das Lied noch?").kind).toBe("unknown");
    expect(parseCommand("Wie lange dauert es?").kind).toBe("unknown");
    expect(parseCommand("Stell einen Timer auf 10 Minuten").kind).toBe("unknown");
    expect(asPlay(parseCommand("Spiel The Final Countdown"))).toMatchObject({ query: "The Final Countdown" });
    expect(asPlay(parseCommand("Spiel Countdown von Beyoncé"))).toMatchObject({ mediaKind: null, query: "Countdown von Beyoncé" });
  });
});

describe("Unverstandenes", () => {
  it("meldet Unbekanntes mit dem bereinigten Text", () => {
    expect(parseCommand("Hey Pi, wie wird das Wetter?")).toEqual({ kind: "unknown", text: "wie wird das Wetter" });
    expect(parseCommand("Hey Pi")).toEqual({ kind: "unknown", text: "" });
    expect(parseCommand("   ")).toEqual({ kind: "unknown", text: "" });
  });

  it("nimmt aus mehreren Erkennungsergebnissen das erste verständliche", () => {
    expect(parseCandidates(["Hey Pi Spielmusik", "Hey Pi spiel Musik von Queen"])).toMatchObject({ kind: "play", query: "Queen" });
    expect(parseCandidates(["bla", "blub"])).toEqual({ kind: "unknown", text: "bla" });
    expect(parseCandidates([])).toEqual({ kind: "unknown", text: "" });
  });
});
