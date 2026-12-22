import type { CalendarEntry, CalendarResponse } from "../src/calendar/types";
import { describe, expect, it } from "vitest";
import { parseAnsi } from "../src/textview/ansi";
import { ansi256, cleanText, fit, musicLine, renderWeek, textWidth, wrap, type TextView } from "../src/textview/render";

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

describe("Text-Ansicht: Fernseher", () => {
  it("bricht Titel an Leerstellen und nach Schrägstrichen um", () => {
    expect(wrap("Elternabend Klasse 9a", 12, 2)).toEqual(["Elternabend", "Klasse 9a"]);
    expect(wrap("Holzmarkt/Bamberg Treffen", 12, 3)).toEqual(["Holzmarkt/", "Bamberg", "Treffen"]);
    expect(wrap("Work-Life-Balance", 10, 3)).toEqual(["Work-Life-", "Balance"]);
    expect(wrap("", 10, 2)).toEqual([]);
  });

  it("trennt zu lange Wörter und kürzt nach den erlaubten Zeilen mit …", () => {
    expect(wrap("Donaudampfschifffahrt", 10, 3)).toEqual(["Donaudamp-", "fschifffa-", "hrt"]);
    expect(wrap("Ein sehr langer Titel mit vielen Wörtern", 10, 2)).toEqual(["Ein sehr", "langer Ti…"]);
    for (const line of wrap("👍👍👍👍👍👍👍", 5, 3)) expect(textWidth(line)).toBeLessThanOrEqual(5);
  });

  const tv = (overrides: Partial<TextView> = {}) => view({ width: 113, height: 32, interactive: false, stacked: true, ...overrides });

  it("stellt im Raster die Zeit über den Titel, mit Luft dazwischen", () => {
    const { lines } = renderWeek(tv());
    expect(lines).toHaveLength(32);
    for (const line of lines) expect(textWidth(line)).toBeLessThanOrEqual(113);
    const time = row(lines, "12:00–13:00");
    expect(time).toBeGreaterThan(0);
    expect(lines[time + 1]).toContain(" Mittagessen ");
    expect(lines[time + 2]).not.toMatch(/Mittagessen|12:30/);
    expect(lines[time + 3]).toContain("─ 12:30 ─");
    // Der Titel steht in derselben Spalte wie die Zeit.
    expect(lines[time + 1].indexOf("Mittagessen")).toBe(lines[time].indexOf("12:00"));
    expect(row(lines, "✗ 18:00–19:00")).toBeGreaterThan(time);
    // Ohne Tastenhilfe: unten steht die Musik.
    expect(lines.at(-1)).toContain("Norah Jones");
  });

  it("rückt bei wenig Platz zusammen", () => {
    const airy = renderWeek(tv()).lines;
    const dense = renderWeek(tv({ height: 16 })).lines;
    const gap = (lines: readonly string[]) => row(lines, "─ 12:30 ─") - row(lines, "12:00–13:00");
    expect(gap(airy)).toBe(3);
    expect(gap(dense)).toBe(2);
  });

  it("färbt Zeit und Titel wie den Termin, den Titel fett", () => {
    const lines = renderWeek(tv({ color: "truecolor" })).lines.join("\n");
    expect(lines).toContain(`${ESC}[38;2;255;255;255;48;2;31;111;235m 19:00–21:00   ${ESC}[0m`);
    // Die letzte Zeile eines Termins ist unterstrichen (4): Dort zieht die Konsole den Trennstrich.
    expect(lines).toContain(`${ESC}[1;4;38;2;255;255;255;48;2;31;111;235m Elternabend   ${ESC}[0m`);
  });

  describe("Trennstrich nach jedem Termin", () => {
    // Ein Tag (Do 10.12.) mit Terminen dicht an dicht: ein Titel über zwei Zeilen, einer in einer Zeile, ein ganztägiger
    // über zwei Zeilen, ein abgelehnter. Spalte 4 der Woche: ab Zeichen 1 + 3 · 16, 15 breit.
    const DAY: CalendarResponse = {
      ...CALENDAR,
      termine: [
        entry("Telefonat mit der Praxis wegen Überweisung", "2026-12-10T07:00:00Z", "2026-12-10T07:45:00Z"),
        entry("Kurz", "2026-12-10T09:50:00Z", "2026-12-10T10:10:00Z", { kalender: 1 }),
        entry("Besprechung", "2026-12-10T14:00:00Z", "2026-12-10T14:50:00Z"),
        entry("Stammtisch", "2026-12-10T17:00:00Z", "2026-12-10T17:30:00Z", { abgesagt: true }),
        entry("Weihnachtsferien", "2026-12-10", "2026-12-11", { ganztags: true, kalender: 2 }),
      ],
    };
    const column = (lines: readonly string[]) =>
      lines.map((line) => {
        let used = 0;
        return parseAnsi(line).filter((segment) => {
          const start = used;
          used += textWidth(segment.text);
          return start === 1 + 3 * 16;
        })[0];
      });

    it("unterstreicht nur die letzte Zeile jedes farbigen Termins", () => {
      const cells = column(renderWeek(tv({ calendar: DAY, color: "truecolor", height: 18 })).lines).filter((cell) => cell?.bg !== undefined);
      const shown = cells.map((cell) => `${cell.text.trim()}${cell.underline === true ? " ▁" : ""}`);
      expect(shown).toEqual([
        "Weihnachtsfer-",
        "ien ▁",
        "08:00–08:45",
        "Telefonat mit",
        "der Praxis we… ▁",
        "10:50–11:10",
        "Kurz ▁",
        "15:00–15:50",
        "Besprechung ▁",
      ]);
      // Dicht an dicht: Die Woche passt nur ohne Leerzeilen, die Termine berühren sich.
      const lines = renderWeek(tv({ calendar: DAY, color: "truecolor", height: 18 })).lines;
      expect(row(lines, "10:50–11:10")).toBe(row(lines, "der Praxis we…") + 1);
    });

    it("unterstreicht nichts ohne Farbfläche, in der Liste und im Terminal", () => {
      const underlined = (overrides: Partial<TextView>) =>
        renderWeek(view({ calendar: DAY, color: "truecolor", ...overrides })).lines.flatMap(parseAnsi).filter((segment) => segment.underline === true);
      // Abgelehnt und vergangen: ohne Fläche, also ohne Strich.
      expect(underlined({ width: 113, height: 40, interactive: false, stacked: true }).map((segment) => segment.text.trim())).not.toContain("Stammtisch");
      expect(underlined({ width: 113, height: 40, interactive: false, stacked: true, nowMs: Date.parse("2026-12-11T12:00:00Z") })).toEqual([]);
      expect(underlined({ width: 56, height: 30, interactive: false, listWeeks: 2, listWrap: true })).toEqual([]);
      expect(underlined({ width: 160, height: 30 })).toEqual([]);
      expect(underlined({ width: 160, height: 30, color: "256" })).toEqual([]);
    });
  });

  it("zeigt in der Liste zwei Wochen, ab heute", () => {
    const { lines, offset } = renderWeek(view({ width: 56, height: 16, interactive: false, listWeeks: 2 }));
    expect(offset).toBe(4);
    expect(lines[3]).toMatch(/^Mi 9\.12\. · heute/);
    const all = renderWeek(view({ width: 56, height: null, interactive: false, listWeeks: 2 })).lines;
    const split = row(all, "── KW 51 · 14.–20. Dezember 2026 ──");
    expect(split).toBeGreaterThan(row(all, "So 13.12."));
    expect(all[split + 1]).toMatch(/^Mo 14\.12\./);
    expect(row(all, "So 20.12.")).toBeGreaterThan(split);
    expect(textWidth(all[split])).toBe(56);
  });

  describe("Liste mit Umbruch", () => {
    const long = "Besprechung mit dem ganzen Kollegium zur Planung der Projektwoche im Februar";
    const withLong = (more: Partial<CalendarEntry> = {}): CalendarResponse => ({
      ...CALENDAR,
      termine: [...CALENDAR.termine, entry(long, "2026-12-10T09:00:00Z", "2026-12-10T10:00:00Z", more)],
    });
    const list = (overrides: Partial<TextView> = {}) =>
      renderWeek(view({ width: 56, height: null, interactive: false, listWeeks: 1, listWrap: true, ...overrides })).lines;

    it("zeigt lange Titel ganz, die Folgezeile unter dem Titel", () => {
      const lines = list({ calendar: withLong() });
      const first = row(lines, "10:00–11:00 Besprechung");
      expect(lines[first]).toMatch(/^ {3}10:00–11:00 Besprechung mit dem ganzen Kollegium zur +$/);
      expect(lines[first + 1]).toMatch(/^ {15}Planung der Projektwoche im Februar +$/);
      expect(lines[first + 2]).toMatch(/^ {3}ab 22:00 Nachtschicht/);
      for (const line of lines) expect(textWidth(line)).toBeLessThanOrEqual(56);
      // Ohne Umbruch (Terminal) bleibt es eine Zeile mit „…“.
      const cut = renderWeek(view({ width: 56, height: null, interactive: false, calendar: withLong() })).lines;
      expect(cut[row(cut, "10:00–11:00 Besprechung")]).toMatch(/^ {3}10:00–11:00 Besprechung mit dem ganzen .*…$/);
    });

    it("bricht ganztägige Titel vom Anfang an um und kürzt erst nach vier Zeilen", () => {
      const huge = `${long} ${long} ${long}`;
      const calendar = { ...CALENDAR, termine: [entry(huge, "2026-12-10", "2026-12-11", { ganztags: true })] };
      const lines = list({ calendar });
      const first = row(lines, "Besprechung");
      expect(lines.slice(first, first + 4).every((line) => line.startsWith("   ") && !line.startsWith("    "))).toBe(true);
      expect(lines[first + 3]).toMatch(/… *$/);
      expect(lines[first + 4]).toMatch(/^Fr 11\.12\./);
    });

    it("streicht bei Abgesagtem nur den Text, nicht die Einrückung", () => {
      const lines = list({ calendar: withLong({ abgesagt: true }), color: "truecolor" });
      const first = row(lines, "Besprechung");
      expect(lines[first]).toContain("✗ 10:00–11:00");
      // Folgezeile: Rand, dann 14 Leerstellen ohne Stil, dann der gestrichene Text.
      expect(lines[first + 1]).toMatch(new RegExp(`▌${ESC}\\[0m {14}${ESC}\\[2;9m`));
    });
  });

  it("beginnt in einer früheren Woche am Montag, auch wenn heute in der zweiten liegt", () => {
    const { lines, offset } = renderWeek(view({ monday: "2026-11-30", width: 56, height: 16, interactive: false, listWeeks: 2 }));
    expect(offset).toBe(0);
    expect(lines[2]).toMatch(/^Mo 30\.11\./);
  });

  it("nennt ausgeblendete Kalender vorn in der Legende und zeigt den Stand rechts", () => {
    const { lines } = renderWeek(tv({ hidden: [1], corner: "Stand 12:25" }));
    expect(lines[1]).toMatch(/^□ ohne Familie {2}■ Termine {2}■ Zeiträume/);
    expect(lines.at(-1)).toMatch(/^▶ Don't Know Why – Norah Jones +Stand 12:25$/);
    expect(textWidth(lines.at(-1) ?? "")).toBe(113);
    // Zu schmal für beides: nur die Musik.
    expect(renderWeek(view({ width: 20, corner: "Stand 12:25" })).lines.at(-2)).not.toContain("Stand");
  });
});

describe("Text-Ansicht im Browser: Farbcodes", () => {
  it("zerlegt Zeilen in Abschnitte mit Stil", () => {
    expect(parseAnsi("ohne Farbe")).toEqual([{ text: "ohne Farbe" }]);
    expect(parseAnsi(`${ESC}[1;38;2;255;255;255;48;2;31;111;235m Text${ESC}[0m Rest`)).toEqual([
      { text: " Text", bold: true, fg: "#ffffff", bg: "#1f6feb" },
      { text: " Rest" },
    ]);
    expect(parseAnsi(`${ESC}[2;9m✗ Abgesagt${ESC}[0m`)).toEqual([{ text: "✗ Abgesagt", dim: true, strike: true }]);
    expect(parseAnsi(`${ESC}[1;7mMi 9.12.${ESC}[m`)).toEqual([{ text: "Mi 9.12.", bold: true, inverse: true }]);
  });

  it("kennt unterstrichen (4) als Ende eines Termins und hebt es mit 24 wieder auf", () => {
    expect(parseAnsi(`${ESC}[1;4;38;2;31;31;31;48;2;159;198;231m Besprechung ${ESC}[0m`)).toEqual([
      { text: " Besprechung ", bold: true, underline: true, fg: "#1f1f1f", bg: "#9fc6e7" },
    ]);
    expect(parseAnsi(`${ESC}[4mEnde${ESC}[24mweiter`)).toEqual([{ text: "Ende", underline: true }, { text: "weiter" }]);
    // Gleiche Farbe, aber einmal unterstrichen: zwei Abschnitte.
    expect(parseAnsi(`${ESC}[48;5;244mA${ESC}[0m${ESC}[4;48;5;244mB${ESC}[0m`)).toEqual([
      { text: "A", bg: "#808080" },
      { text: "B", underline: true, bg: "#808080" },
    ]);
  });

  it("kennt die 256er-Palette und legt Gleiches zusammen", () => {
    expect(parseAnsi(`${ESC}[38;5;196mrot${ESC}[0m`)).toEqual([{ text: "rot", fg: "#ff0000" }]);
    expect(parseAnsi(`${ESC}[48;5;244mgrau${ESC}[0m`)).toEqual([{ text: "grau", bg: "#808080" }]);
    expect(parseAnsi(`${ESC}[2m│${ESC}[0m${ESC}[2m─${ESC}[0m`)).toEqual([{ text: "│─", dim: true }]);
  });

  it("ergibt zusammen genau den Text der Zeile", () => {
    for (const line of renderWeek(view({ color: "truecolor" })).lines) {
      const text = parseAnsi(line).map((segment) => segment.text).join("");
      expect(text).not.toContain(ESC);
      expect(textWidth(text)).toBeLessThanOrEqual(160);
    }
  });
});
