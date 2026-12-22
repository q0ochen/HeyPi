import { renderWeek, type CalendarResponse } from "@heypi/core";
import { describe, expect, it } from "vitest";
import { BACKGROUND, FOREGROUND, cells, continuesBelow, covered, look, metrics, pieces } from "./draw";

const ESC = String.fromCharCode(27);

describe("Konsole: Größe", () => {
  it("füllt mit 113 bzw. 56 Zeichen die Breite des Fernsehers", () => {
    // 960 × 540 Pixel bei Faktor 2 (Full HD), abzüglich Rand; DejaVu Sans Mono: 0,602 je Pixel Schriftgröße.
    const week = metrics(921.6, 516.24, 113, 0.602, 2);
    expect(week.fontSize).toBe(13.5);
    expect(week.lineHeight).toBe(15.5);
    expect(week.rows).toBe(33);
    expect(113 * 0.602 * week.fontSize).toBeLessThanOrEqual(921.6);
    const list = metrics(921.6, 516.24, 56, 0.602, 2);
    expect(list.fontSize).toBe(27.3);
    expect(list.rows).toBe(16);
  });

  it("bleibt bei winzigen Fenstern brauchbar", () => {
    expect(metrics(10, 10, 113, 0.602, 0)).toEqual({ fontSize: 4, lineHeight: 4, rows: 2 });
  });
});

describe("Konsole: Zeichen außerhalb der Schrift", () => {
  it("kennt die Zeichen der mitgelieferten Schrift", () => {
    for (const character of ["A", "ß", "Ł", "–", "…", "„", "€", "→", "─", "┼", "▌", "■", "□", "▶", "✗"]) expect(covered(character)).toBe(true);
    for (const character of ["👍", "日", "Ж", `e${String.fromCodePoint(0x301)}`]) expect(covered(character)).toBe(false);
  });

  it("legt fremde Zeichen in Kästchen so breit, wie der Zeichner zählt", () => {
    expect(cells("Grüße")).toEqual([{ text: "Grüße", box: 0 }]);
    expect(cells("Party 🎉 jetzt")).toEqual([
      { text: "Party ", box: 0 },
      { text: "🎉", box: 2 },
      { text: " jetzt", box: 0 },
    ]);
    expect(cells("Жк")).toEqual([
      { text: "Ж", box: 1 },
      { text: "к", box: 1 },
    ]);
  });
});

describe("Konsole: Farbflächen und Trennstriche", () => {
  const blue = `${ESC}[38;2;31;31;31;48;2;159;198;231m`;
  const pink = `${ESC}[38;2;31;31;31;48;2;246;145;178m`;
  const bar = `${ESC}[2m│${ESC}[0m`;
  /** Letzte Zeile eines Termins: dieselbe Farbe, dazu unterstrichen (4). */
  const ended = (style: string, text: string) => `${style.slice(0, -1)};4m${text}${ESC}[0m`;

  it("zählt die Spalten der Abschnitte und tauscht bei umgekehrt die Farben", () => {
    expect(pieces(`${bar}${blue} 08:00 ${ESC}[0m${bar}`).map(({ start, end, bg }) => [start, end, bg])).toEqual([
      [0, 1, undefined],
      [1, 8, "#9fc6e7"],
      [8, 9, undefined],
    ]);
    const [today] = pieces(`${ESC}[1;7m Di 8.12. ${ESC}[0m`);
    expect([today.fg, today.bg]).toEqual([BACKGROUND, FOREGROUND]);
  });

  it("lässt eine Fläche in die nächste Zeile reichen, wenn sie dort weitergeht und hier kein Termin endet", () => {
    const top = pieces(`${bar}${blue} 08:00–08:45 ${ESC}[0m${bar}`);
    const middle = pieces(`${bar}${blue} Telefonat   ${ESC}[0m${bar}`);
    const last = pieces(`${bar}${ended(blue, " der Praxis  ")}${bar}`);
    const next = pieces(`${bar}${pink} 10:50–11:10 ${ESC}[0m${bar}`);
    expect(look(top[1], middle)?.classes).toEqual(["flaeche", "weiter"]);
    expect(look(middle[1], last)?.classes).toEqual(["flaeche", "weiter"]);
    // Letzte Zeile des Termins: der Trennstrich, nie weiter – auch wenn der nächste Termin dieselbe Farbe hat.
    expect(look(last[1], next)?.classes).toEqual(["flaeche", "ende"]);
    expect(look(last[1], pieces(`${bar}${blue} 12:00–12:15 ${ESC}[0m${bar}`))?.classes).toEqual(["flaeche", "ende"]);
    // Andere Farbe, schmaler, verschoben oder keine Zeile darunter: nicht weiter.
    expect(continuesBelow(top[1], next)).toBe(false);
    expect(continuesBelow(top[1], pieces(`${bar}${blue} kurz${ESC}[0m${bar}`))).toBe(false);
    expect(continuesBelow(top[1], pieces(`${bar} ${blue}08:00–08:45 ${ESC}[0m${bar}`))).toBe(false);
    expect(continuesBelow(top[1], undefined)).toBe(false);
    expect(look(top[1], middle)).toEqual({ classes: ["flaeche", "weiter"], color: "#1f1f1f", background: "#9fc6e7" });
  });

  it("zeichnet Text ohne Fläche wie bisher", () => {
    expect(look(pieces("nur Text")[0], undefined)).toBeNull();
    expect(look(pieces(`${ESC}[2;9m✗ Abgesagt${ESC}[0m`)[0], undefined)).toEqual({ classes: ["blass", "durch"] });
    expect(look(pieces(`${ESC}[1;38;2;255;107;107m─ 16:25 ─${ESC}[0m`)[0], undefined)).toEqual({ classes: ["fett"], color: "#ff6b6b" });
    // „heute“ im Kopf: eine Fläche, die nicht weitergeht.
    const head = pieces(`${bar}${ESC}[1;7m Di 8.12.     ${ESC}[0m${bar}`)[1];
    expect(look(head, pieces(`${ESC}[2m├──────────────┼${ESC}[0m`))?.classes).toEqual(["fett", "flaeche"]);
  });

  it("verbindet die Zeilen eines Termins und trennt die Termine – so, wie der Zeichner die Woche liefert", () => {
    const calendar: CalendarResponse = {
      erreichbar: true,
      stand: "2026-12-09T11:25:00Z",
      zeitzone: "Europe/Berlin",
      kalender: [{ name: "Termine", farbe: "#9fc6e7" }],
      termine: [
        { id: "a", titel: "Telefonat mit der Praxis wegen Überweisung", beginn: "2026-12-10T07:00:00Z", ende: "2026-12-10T07:45:00Z", ganztags: false, abgesagt: false, kalender: 0 },
        { id: "b", titel: "Besprechung", beginn: "2026-12-10T14:00:00Z", ende: "2026-12-10T14:50:00Z", ganztags: false, abgesagt: false, kalender: 0 },
      ],
    };
    const { lines } = renderWeek({
      monday: "2026-12-07",
      calendar,
      music: "",
      note: null,
      prompt: null,
      nowMs: Date.parse("2026-12-09T11:30:00Z"),
      zone: "Europe/Berlin",
      width: 113,
      height: 12,
      offset: null,
      color: "truecolor",
      interactive: false,
      stacked: true,
    });
    const placed = lines.map(pieces);
    const thursday = placed.flatMap((line, index) =>
      line.filter((piece) => piece.start === 1 + 3 * 16 && piece.bg !== undefined).map((piece) => `${piece.segment.text.trim()}: ${look(piece, placed[index + 1])?.classes.join(" ")}`),
    );
    expect(thursday).toEqual([
      "08:00–08:45: flaeche weiter",
      "Telefonat mit: fett flaeche weiter",
      "der Praxis we…: fett flaeche ende",
      "15:00–15:50: flaeche weiter",
      "Besprechung: fett flaeche ende",
    ]);
  });
});
