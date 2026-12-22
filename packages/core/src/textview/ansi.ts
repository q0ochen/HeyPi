// Zerlegt eine Zeile der Text-Ansicht in Abschnitte mit Stil, damit ein Browser sie zeichnen kann (Konsole am Fernseher).
// Die Zeilen tragen Farbcodes wie im Terminal (SGR); render.ts schreibt fett (1), blass (2), unterstrichen (4),
// umgekehrt (7), durchgestrichen (9), Farben (38/48 mit ;2;r;g;b oder ;5;n) und zurück (0).

export interface AnsiSegment {
  readonly text: string;
  /** Schrift als #rrggbb; fehlt: die Standardfarbe. */
  readonly fg?: string;
  /** Hintergrund als #rrggbb; fehlt: kein eigener. */
  readonly bg?: string;
  readonly bold?: boolean;
  readonly dim?: boolean;
  readonly strike?: boolean;
  /** Schrift- und Hintergrundfarbe getauscht (wie im Terminal). */
  readonly inverse?: boolean;
  /** Unterstrichen: am Fernseher die letzte Zeile eines Termins, darunter kommt der Trennstrich. */
  readonly underline?: boolean;
}

type Style = { -readonly [Key in Exclude<keyof AnsiSegment, "text">]?: AnsiSegment[Key] };

const ESC = String.fromCharCode(27);
const SGR = new RegExp(`${ESC}\\[([0-9;]*)m`, "g");
const LEVELS = [0, 95, 135, 175, 215, 255];
/** Die 16 Grundfarben, wie xterm sie zeigt (render.ts schreibt sie nicht, aber andere Quellen könnten). */
const BASIC = [
  "#000000", "#cd0000", "#00cd00", "#cdcd00", "#0000ee", "#cd00cd", "#00cdcd", "#e5e5e5",
  "#7f7f7f", "#ff0000", "#00ff00", "#ffff00", "#5c5cff", "#ff00ff", "#00ffff", "#ffffff",
];

function hex(red: number, green: number, blue: number): string {
  return `#${[red, green, blue].map((value) => Math.min(255, Math.max(0, value)).toString(16).padStart(2, "0")).join("")}`;
}

/** Farbe Nummer `index` der 256er-Palette. */
function palette(index: number): string | undefined {
  if (!Number.isInteger(index) || index < 0 || index > 255) return undefined;
  if (index < 16) return BASIC[index];
  if (index >= 232) {
    const gray = 8 + 10 * (index - 232);
    return hex(gray, gray, gray);
  }
  const cube = index - 16;
  return hex(LEVELS[Math.floor(cube / 36)], LEVELS[Math.floor(cube / 6) % 6], LEVELS[cube % 6]);
}

function apply(style: Style, codes: string): Style {
  const parts = codes === "" ? [0] : codes.split(";").map(Number);
  const next: Style = { ...style };
  for (let index = 0; index < parts.length; index++) {
    const code = parts[index];
    if (code === 0) for (const key of Object.keys(next) as (keyof Style)[]) delete next[key];
    else if (code === 1) next.bold = true;
    else if (code === 2) next.dim = true;
    else if (code === 4) next.underline = true;
    else if (code === 7) next.inverse = true;
    else if (code === 9) next.strike = true;
    else if (code === 22) {
      delete next.bold;
      delete next.dim;
    } else if (code === 24) delete next.underline;
    else if (code === 27) delete next.inverse;
    else if (code === 29) delete next.strike;
    else if (code === 39) delete next.fg;
    else if (code === 49) delete next.bg;
    else if (code === 38 || code === 48) {
      let color: string | undefined;
      if (parts[index + 1] === 2) {
        color = hex(parts[index + 2] ?? 0, parts[index + 3] ?? 0, parts[index + 4] ?? 0);
        index += 4;
      } else if (parts[index + 1] === 5) {
        color = palette(parts[index + 2] ?? -1);
        index += 2;
      }
      const key = code === 38 ? "fg" : "bg";
      if (color === undefined) delete next[key];
      else next[key] = color;
    }
  }
  return next;
}

function sameStyle(a: Style, b: Style): boolean {
  return (
    a.fg === b.fg &&
    a.bg === b.bg &&
    a.bold === b.bold &&
    a.dim === b.dim &&
    a.strike === b.strike &&
    a.inverse === b.inverse &&
    a.underline === b.underline
  );
}

/** Abschnitte einer Zeile; gleich gestaltete Nachbarn werden zusammengelegt, die Farbcodes verschwinden. */
export function parseAnsi(line: string): AnsiSegment[] {
  const segments: { text: string; style: Style }[] = [];
  let style: Style = {};
  let last = 0;
  const push = (text: string) => {
    if (text === "") return;
    const previous = segments.at(-1);
    if (previous !== undefined && sameStyle(previous.style, style)) previous.text += text;
    else segments.push({ text, style });
  };
  for (const match of line.matchAll(SGR)) {
    push(line.slice(last, match.index));
    style = apply(style, match[1]);
    last = match.index + match[0].length;
  }
  push(line.slice(last));
  return segments.map(({ text, style: own }) => ({ text, ...own }));
}
