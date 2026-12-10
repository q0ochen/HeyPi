import type { CalendarEntry, CalendarResponse } from "@heypi/core";
import { describe, expect, it } from "vitest";
import { colorMode, editWish, keyAction, parseAddress, parseArgs, UsageError } from "../src/terminal/options";
import { ansi256, cleanText, fit, musicLine, renderWeek, textWidth, type TextView } from "../src/terminal/render";

const ESC = String.fromCharCode(27);
// Mittwoch, 9. Dezember 2026, 12:30 in Berlin (UTC+1).
const NOW = Date.parse("2026-12-09T11:30:00Z");

function entry(titel: string, beginn: string, ende: string, extra: Partial<CalendarEntry> = {}): CalendarEntry {
  return { id: `${titel}-${beginn}`, titel, beginn, ende, ganztags: false, abgesagt: false, kalender: 0, ...extra };
}

const CALENDAR: CalendarResponse = {
  erreichbar: true,
  stand: "2026-12-09T11:25:00Z",
  zeitzone: "Europe/Berlin",
  kalender: [
    { name: "Termine", farbe: "#1f6feb" },
    { name: "Familie", farbe: "#2e7d32" },
    { name: "Zeiträume", farbe: "#8e24aa" },
  ],
  termine: [
    entry("Wochentermin", "2026-12-07T09:00:00Z", "2026-12-07T10:00:00Z"),
    entry("Mittagessen", "2026-12-09T11:00:00Z", "2026-12-09T12:00:00Z", { kalender: 1 }),
    entry("Elternabend", "2026-12-09T18:00:00Z", "2026-12-09T20:00:00Z"),
    entry("Abgesagt", "2026-12-09T17:00:00Z", "2026-12-09T18:00:00Z", { abgesagt: true }),
    entry("Nachtschicht", "2026-12-10T21:00:00Z", "2026-12-11T01:00:00Z"),
    entry("Ferien", "2026-12-10", "2026-12-13", { ganztags: true, kalender: 2 }),
    entry("Konferenz", "2026-12-11T08:00:00Z", "2026-12-13T11:00:00Z"),
    // Ein Titel mit Steuerzeichen darf das Terminal nicht steuern.
    entry(`Böse${ESC}[31m Rot`, "2026-12-13T14:00:00Z", "2026-12-13T15:00:00Z"),
  ],
};

function view(overrides: Partial<TextView> = {}): TextView {
  return {
    monday: "2026-12-07",
    calendar: CALENDAR,
    music: "▶ Don't Know Why – Norah Jones",
    note: null,
    prompt: null,
    nowMs: NOW,
    zone: "Europe/Berlin",
    width: 160,
    height: 30,
    offset: null,
    color: "none",
    interactive: true,
    ...overrides,
  };
}

/** Zeile, in der `text` steht (−1: keine). */
function row(lines: readonly string[], text: string): number {
  return lines.findIndex((line) => line.includes(text));
}

describe("Text-Ansicht: Breiten", () => {
  it("zählt Spalten wie das Terminal", () => {
    expect(textWidth("Termin")).toBe(6);
    expect(textWidth("Grüße")).toBe(5);
    expect(textWidth(`e${String.fromCodePoint(0x301)}`)).toBe(1);
    expect(textWidth("日本")).toBe(4);
    expect(textWidth("👍")).toBe(2);
  });

  it("füllt auf oder kürzt mit …", () => {
    expect(fit("Hallo", 7)).toBe("Hallo  ");
    expect(fit("Hallo Welt", 6)).toBe("Hallo…");
    expect(textWidth(fit("日本語", 4))).toBe(4);
    expect(fit("x", 0)).toBe("");
  });

  it("entfernt Steuer- und Richtungszeichen aus Titeln", () => {
    expect(cleanText(`A${ESC}[2JB\nC`)).toBe("A [2JB C");
    expect(cleanText(`a${String.fromCharCode(0x202e)}b`)).toBe("a b");
    expect(cleanText("  Zu   viel  Platz ")).toBe("Zu viel Platz");
  });

  it("rechnet Farben in die 256er-Palette um", () => {
    expect(ansi256("#ff0000")).toBe(196);
    expect(ansi256("#000000")).toBe(16);
    expect(ansi256("#ffffff")).toBe(231);
    expect(ansi256("#808080")).toBe(244);
  });
});

describe("Text-Ansicht: Musik", () => {
  it("zeigt, was läuft", () => {
    const status = (zustand: string, titel: string | null = "Sunrise") => ({
      musik: { erreichbar: true, zustand, titel, kuenstler: titel === null ? null : "Norah Jones" },
    });
    expect(musicLine(null)).toBe("Verbinde mit HeyPi …");
    expect(musicLine(status("playing"))).toBe("▶ Sunrise – Norah Jones");
    expect(musicLine(status("paused"))).toBe("Pause: Sunrise – Norah Jones");
    expect(musicLine(status("idle", null))).toBe("Keine Musik");
    expect(musicLine({ musik: { erreichbar: false, zustand: "unknown", titel: null, kuenstler: null, fehler: "Music Assistant schläft." } })).toBe(
      "Music Assistant schläft.",
    );
  });
});

describe("Text-Ansicht: Woche in Spalten", () => {
  const { lines } = renderWeek(view());

  it("füllt das Fenster genau und bleibt in der Breite", () => {
    expect(lines).toHaveLength(30);
    for (const line of lines) expect(textWidth(line)).toBeLessThanOrEqual(160);
  });

  it("zeigt Kopf, Uhr, Legende und Tage", () => {
    expect(lines[0]).toMatch(/^KW 50 · 7\.–13\. Dezember 2026 +Mi 9\.12\. 12:30$/);
    expect(lines[1]).toContain("■ Termine  ■ Familie  ■ Zeiträume");
    expect(lines[3]).toContain("Mo 7.12.");
    expect(lines[3]).toContain("So 13.12.");
    expect(lines.at(-2)).toContain("▶ Don't Know Why – Norah Jones");
    expect(lines.at(-1)).toContain("q Ende");
  });

  it("ordnet den heutigen Tag um die Jetzt-Linie", () => {
    const lunch = row(lines, "12:00 Mittagessen");
    const now = row(lines, "─ 12:30 ─");
    const declined = row(lines, "✗ 18:00 Abgesagt");
    const evening = row(lines, "19:00 Elternabend");
    expect(lunch).toBeGreaterThan(0);
    expect(now).toBe(lunch + 1);
    expect(declined).toBe(now + 1);
    expect(evening).toBe(declined + 1);
  });

  it("zeigt mehrtägige Termine an jedem Tag", () => {
    expect(row(lines, "22:00 Nachtschicht")).toBeGreaterThan(0);
    expect(row(lines, "bis 02:00 Nacht")).toBeGreaterThan(0);
    expect(row(lines, "… Konferenz")).toBeGreaterThan(0);
    expect(row(lines, "bis 12:00 Konferenz")).toBeGreaterThan(0);
    expect(lines.join("\n").match(/Ferien/g)).toHaveLength(3);
  });

  it("schreibt ohne Farben keine Steuerzeichen, auch nicht aus Titeln", () => {
    expect(lines.join("\n")).not.toContain(ESC);
    expect(row(lines, "15:00 Böse [31m Rot")).toBeGreaterThan(0);
  });

  it("färbt Termine nach Kalender", () => {
    const truecolor = renderWeek(view({ color: "truecolor" })).lines.join("\n");
    expect(truecolor).toContain(`${ESC}[38;2;255;255;255;48;2;31;111;235m 19:00 Elternabend`);
    // Abgelehnt: blass und durchgestrichen.
    expect(truecolor).toContain(`${ESC}[2;9m✗ 18:00 Abgesagt${ESC}[0m `);
    expect(renderWeek(view({ color: "256" })).lines.join("\n")).toContain(`;48;5;${ansi256("#1f6feb")}m 19:00 Elternabend`);
    // Helle Farbe wie Hellblau aus Google Kalender: dunkle Schrift.
    const light = { ...CALENDAR, kalender: [{ name: "Termine", farbe: "#9fc6e7" }, ...CALENDAR.kalender.slice(1)] };
    expect(renderWeek(view({ color: "truecolor", calendar: light })).lines.join("\n")).toContain(`${ESC}[38;2;31;31;31;48;2;159;198;231m 19:00 Elternabend`);
  });

  it("wechselt bei wenig Platz zur Liste", () => {
    expect(renderWeek(view({ width: 60 })).lines.join("\n")).not.toContain("┌");
    expect(renderWeek(view({ height: 10 })).lines.join("\n")).not.toContain("┌");
  });
});

describe("Text-Ansicht: Woche als Liste", () => {
  it("gibt die ganze Woche einmal aus, mit Zeitspannen", () => {
    const { lines } = renderWeek(view({ width: 50, height: null, interactive: false }));
    expect(lines).toEqual([
      expect.stringMatching(/^KW 50 · 7\.–13\. Dezember 2026/),
      expect.stringContaining("■ Termine"),
      expect.stringMatching(/^Mo 7\.12\. +$/),
      expect.stringMatching(/^ {3}10:00–11:00 Wochentermin +$/),
      expect.stringMatching(/^Di 8\.12\. +$/),
      expect.stringMatching(/^ {2}– +$/),
      expect.stringMatching(/^Mi 9\.12\. · heute +$/),
      expect.stringMatching(/^ {3}12:00–13:00 Mittagessen +$/),
      expect.stringMatching(/^ {2}─ 12:30 ─+$/),
      expect.stringMatching(/^ {3}✗ 18:00–19:00 Abgesagt +$/),
      expect.stringMatching(/^ {3}19:00–21:00 Elternabend +$/),
      expect.stringMatching(/^Do 10\.12\. +$/),
      expect.stringMatching(/^ {3}Ferien +$/),
      expect.stringMatching(/^ {3}ab 22:00 Nachtschicht +$/),
      expect.stringMatching(/^Fr 11\.12\. +$/),
      expect.stringMatching(/^ {3}Ferien +$/),
      expect.stringMatching(/^ {3}bis 02:00 Nachtschicht +$/),
      expect.stringMatching(/^ {3}ab 09:00 Konferenz +$/),
      expect.stringMatching(/^Sa 12\.12\. +$/),
      expect.stringMatching(/^ {3}Ferien +$/),
      expect.stringMatching(/^ {3}… Konferenz +$/),
      expect.stringMatching(/^So 13\.12\. +$/),
      expect.stringMatching(/^ {3}bis 12:00 Konferenz +$/),
      expect.stringMatching(/^ {3}15:00–16:00 Böse \[31m Rot +$/),
      expect.stringContaining("Norah Jones"),
    ]);
  });

  it("beginnt im kleinen Fenster heute und zeigt, was fehlt", () => {
    const home = renderWeek(view({ width: 50, height: 12 }));
    expect(home.lines).toHaveLength(12);
    expect(home.offset).toBe(4);
    expect(home.lines[2]).toMatch(/^▲ noch 4 Zeilen · ↑ *$/);
    expect(home.lines[3]).toMatch(/^Mi 9\.12\. · heute/);
    expect(home.lines[9]).toMatch(/^▼ noch 12 Zeilen · ↓ *$/);

    const top = renderWeek(view({ width: 50, height: 12, offset: 0 }));
    expect(top.lines[2]).toMatch(/^Mo 7\.12\./);
    expect(top.lines[9]).toMatch(/^▼ noch 15 Zeilen · ↓ *$/);

    const end = renderWeek(view({ width: 50, height: 12, offset: 999 }));
    expect(end.offset).toBe(15);
    expect(end.lines[2]).toMatch(/^▲ noch 15 Zeilen · ↑ *$/);
    expect(end.lines[9]).toMatch(/^ {3}15:00–16:00 Böse/);
  });

  it("lässt heute oben, auch wenn der Rest der Woche nicht das Fenster füllt", () => {
    const home = renderWeek(view({ width: 50, height: 24 }));
    expect(home.offset).toBe(4);
    expect(home.lines[2]).toMatch(/^▲ noch 4 Zeilen · ↑ *$/);
    expect(home.lines[3]).toMatch(/^Mi 9\.12\. · heute/);
    expect(home.lines.join("\n")).not.toContain("▼");
    expect(home.lines.at(-3)).toBe("");
    // ↓ führt hier nicht wieder nach oben.
    expect(renderWeek(view({ width: 50, height: 24, offset: 5 })).offset).toBe(4);
  });

  it("zeigt in anderen Wochen ab Montag und ohne Kalender einen Hinweis", () => {
    const next = renderWeek(view({ monday: "2026-12-14", width: 50, height: 12 }));
    expect(next.lines[0]).toMatch(/^KW 51 · 14\.–20\. Dezember 2026/);
    expect(next.lines[2]).toMatch(/^Mo 14\.12\./);
    const none = renderWeek(view({ calendar: { erreichbar: false, stand: null, zeitzone: "Europe/Berlin", kalender: [], termine: [] } }));
    expect(none.lines[1]).toContain("Kein Kalender eingetragen: sudo heypi kalender");
    expect(renderWeek(view({ calendar: null })).lines[1]).toContain("Lade den Kalender …");
  });

  it("zeigt Hinweise, Fehler und das Feld für den Musikwunsch statt der Tastenhilfe", () => {
    expect(renderWeek(view({ note: "Pause." })).lines.at(-1)).toMatch(/^Pause\. *$/);
    expect(renderWeek(view({ calendar: { ...CALENDAR, fehler: "Google antwortet nicht." } })).lines.at(-1)).toMatch(/^Kalender: Google antwortet nicht\./);
    expect(renderWeek(view({ prompt: "Norah" })).lines.at(-1)).toMatch(/^Musikwunsch: Norah▏ · Enter spielt · Esc bricht ab/);
    const long = renderWeek(view({ width: 30, prompt: "Ein sehr langer Wunsch, der nicht passt" })).lines.at(-1) ?? "";
    expect(long).toContain("passt▏");
    expect(textWidth(long)).toBeLessThanOrEqual(30);
    expect(renderWeek(view({ width: 40 })).lines.at(-1)).toMatch(/^←\/→ · t · q Ende/);
  });
});

describe("Text-Ansicht: Aufruf und Tasten", () => {
  it("liest die Angaben", () => {
    expect(parseArgs([])).toEqual({ once: false, week: null, help: false });
    expect(parseArgs(["--einmal", "--woche", "2026-12-14"])).toEqual({ once: true, week: "2026-12-14", help: false });
    expect(parseArgs(["--woche=2026-12-14", "-h"])).toEqual({ once: false, week: "2026-12-14", help: true });
    expect(() => parseArgs(["--woche", "14.12."])).toThrow(UsageError);
    expect(() => parseArgs(["--woche"])).toThrow(UsageError);
    expect(() => parseArgs(["--farbe"])).toThrow(/Unbekannte Angabe: --farbe/);
  });

  it("liest die Adresse aus der Datei von heypi monitor an", () => {
    expect(parseAddress("http://127.0.0.1:8930/monitor#token=abc%2Bdef\n")).toEqual({ base: "http://127.0.0.1:8930", token: "abc+def" });
    expect(parseAddress("http://127.0.0.1:8930/monitor")).toBeNull();
    expect(parseAddress("http://127.0.0.1:8930/monitor#token=")).toBeNull();
    expect(parseAddress("file:///etc/passwd#token=x")).toBeNull();
    expect(parseAddress("Unsinn#token=x")).toBeNull();
  });

  it("nimmt Farben nur im Terminal", () => {
    expect(colorMode({}, false)).toBe("none");
    expect(colorMode({}, true)).toBe("256");
    expect(colorMode({ COLORTERM: "truecolor" }, true)).toBe("truecolor");
    expect(colorMode({ NO_COLOR: "1", COLORTERM: "truecolor" }, true)).toBe("none");
    expect(colorMode({ NO_COLOR: "" }, true)).toBe("256");
    expect(colorMode({ TERM: "dumb" }, true)).toBe("none");
  });

  it("kennt die Tasten des Browser-Monitors", () => {
    expect(keyAction("q", { name: "q" })).toEqual({ kind: "quit" });
    expect(keyAction("c", { name: "c", ctrl: true })).toEqual({ kind: "quit" });
    expect(keyAction(undefined, { name: "right" })).toEqual({ kind: "week", step: 1 });
    expect(keyAction("n", { name: "n" })).toEqual({ kind: "week", step: 1 });
    expect(keyAction(undefined, { name: "pageup" })).toEqual({ kind: "week", step: -1 });
    expect(keyAction("k", { name: "k" })).toEqual({ kind: "week", step: -1 });
    expect(keyAction("T", { name: "t", shift: true })).toEqual({ kind: "today" });
    expect(keyAction(undefined, { name: "home" })).toEqual({ kind: "today" });
    expect(keyAction(undefined, { name: "down" })).toEqual({ kind: "scroll", step: 1 });
    expect(keyAction("r", { name: "r" })).toEqual({ kind: "refresh" });
    expect(keyAction(" ", { name: "space" })).toEqual({ kind: "pause" });
    expect(keyAction(">", { sequence: ">" })).toEqual({ kind: "next" });
    expect(keyAction("/", { sequence: "/" })).toEqual({ kind: "wish" });
    expect(keyAction("\r", { name: "return" })).toEqual({ kind: "wish" });
    expect(keyAction("x", { name: "x" })).toEqual({ kind: "none" });
  });

  it("bearbeitet den Musikwunsch", () => {
    expect(editWish("Nor", "a", { name: "a" })).toEqual({ text: "Nora", done: null });
    expect(editWish("Bj", "ö", { sequence: "ö" })).toEqual({ text: "Bjö", done: null });
    expect(editWish("Norah", " ", { name: "space" })).toEqual({ text: "Norah ", done: null });
    expect(editWish("Hi👍", undefined, { name: "backspace" })).toEqual({ text: "Hi", done: null });
    expect(editWish("Nora", "\r", { name: "return" })).toEqual({ text: "Nora", done: "send" });
    expect(editWish("Nora", undefined, { name: "escape" })).toEqual({ text: "Nora", done: "cancel" });
    expect(editWish("Nora", `${ESC}[A`, { name: "up" })).toEqual({ text: "Nora", done: null });
  });
});
