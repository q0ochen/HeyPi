// Konsole am Fernseher: die Zeilen der Text-Ansicht als Seite – so groß, wie der Bildschirm es zulässt.
import { parseAnsi, textWidth, type AnsiSegment } from "@heypi/core";
import font from "./schrift/zeichen.json";

/** Zeilenabstand im Verhältnis zur Schrift: so berühren sich die Rahmenlinien von DejaVu Sans Mono fast. */
export const LINE_HEIGHT = 1.17;
/** Farben der Seite; der Zeichner kennt nur „Standard“, umgekehrt heißt: diese beiden getauscht. */
export const FOREGROUND = "#d6dae2";
export const BACKGROUND = "#0b0d10";

export interface Metrics {
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly rows: number;
}

/**
 * Schriftgröße, bei der `columns` Zeichen genau in `width` Pixel passen (auf 1/20 Pixel abgerundet), Zeilenhöhe auf
 * ganze Bildpunkte des Geräts gerundet und wie viele Zeilen in `height` passen. `advance`: Breite eines Zeichens je
 * Pixel Schriftgröße (DejaVu Sans Mono: 0,602).
 */
export function metrics(width: number, height: number, columns: number, advance: number, pixelRatio: number): Metrics {
  const ratio = pixelRatio > 0 ? pixelRatio : 1;
  const fontSize = Math.max(4, Math.floor((width / columns / advance) * 20) / 20);
  const lineHeight = Math.max(1, Math.floor(fontSize * LINE_HEIGHT * ratio) / ratio);
  return { fontSize, lineHeight, rows: Math.max(1, Math.floor(height / lineHeight)) };
}

const COVERED: readonly (readonly [number, number])[] = font.bereiche.map(([from, to]) => [Number.parseInt(from, 16), Number.parseInt(to, 16)] as const);
const graphemes = new Intl.Segmenter("de", { granularity: "grapheme" });

/** Hat die mitgelieferte Schrift dieses Zeichen (genau ein Codepunkt aus zeichen.json)? */
export function covered(grapheme: string): boolean {
  const code = grapheme.codePointAt(0);
  if (code === undefined || String.fromCodePoint(code) !== grapheme) return false;
  return COVERED.some(([from, to]) => code >= from && code <= to);
}

/** Ein Stück Text: `box` 0 heißt am Stück in der Schrift, 1 oder 2 ein eigenes Kästchen so vieler Zeichen Breite. */
export interface Cell {
  readonly text: string;
  readonly box: 0 | 1 | 2;
}

/**
 * Zerlegt Text so, dass die Spalten stehen bleiben: Was die Schrift hat, bleibt am Stück; jedes andere Zeichen (Emoji,
 * fremde Schriften) kommt in ein Kästchen fester Breite – so breit, wie der Zeichner es gezählt hat.
 */
export function cells(text: string): Cell[] {
  const result: Cell[] = [];
  let run = "";
  for (const { segment } of graphemes.segment(text)) {
    if (covered(segment)) {
      run += segment;
      continue;
    }
    if (run !== "") result.push({ text: run, box: 0 });
    run = "";
    result.push({ text: segment, box: textWidth(segment) === 2 ? 2 : 1 });
  }
  if (run !== "") result.push({ text: run, box: 0 });
  return result;
}

function cellNodes(doc: Document, text: string): Node[] {
  return cells(text).map((cell) => {
    if (cell.box === 0) return doc.createTextNode(cell.text);
    const box = doc.createElement("span");
    box.className = cell.box === 2 ? "zelle2" : "zelle1";
    box.textContent = cell.text;
    return box;
  });
}

/** Ein Abschnitt mit seinen Spalten in der Zeile und den Farben, wie sie gezeichnet werden (umgekehrt schon getauscht). */
export interface Piece {
  readonly segment: AnsiSegment;
  readonly start: number;
  readonly end: number;
  readonly fg: string | undefined;
  readonly bg: string | undefined;
}

/** Zerlegt eine Zeile des Zeichners in Abschnitte mit ihren Spalten (gezählt wie im Terminal). */
export function pieces(line: string): Piece[] {
  let column = 0;
  return parseAnsi(line).map((segment) => {
    let { fg, bg } = segment;
    if (segment.inverse === true) [fg, bg] = [bg ?? BACKGROUND, fg ?? FOREGROUND];
    const start = column;
    column += textWidth(segment.text);
    return { segment, start, end: column, fg, bg };
  });
}

/**
 * Geht die Farbfläche in der Zeile darunter weiter – gleiche Farbe über denselben Spalten – und endet hier kein Termin?
 * Dann reicht sie ein Stück in die nächste Zeile, unter deren Fläche: So bleibt keine Naht, auch wenn ein Gerät die
 * Zeilen auf Bruchteile eines Bildpunkts legt.
 */
export function continuesBelow(piece: Piece, below: readonly Piece[] | undefined): boolean {
  if (piece.bg === undefined || piece.segment.underline === true || below === undefined) return false;
  return below.some((other) => other.bg === piece.bg && other.start <= piece.start && other.end >= piece.end);
}

/** Wie ein Abschnitt gezeichnet wird: Klassen aus konsole.css und Farben (die setzt die Seite über das DOM). */
export interface Look {
  readonly classes: readonly string[];
  readonly color?: string;
  readonly background?: string;
}

/**
 * Klassen und Farben eines Abschnitts; null: einfacher Text ohne eigenen Stil. Eine Farbfläche füllt die ganze Zeile
 * (`flaeche`); unterstrichen heißt „hier endet ein Termin“ (`ende`: unten der Trennstrich), sonst reicht sie in die
 * nächste Zeile, wenn sie dort weitergeht (`weiter`).
 */
export function look(piece: Piece, below: readonly Piece[] | undefined): Look | null {
  const { segment, fg, bg } = piece;
  const classes: string[] = [];
  if (segment.bold === true) classes.push("fett");
  if (segment.dim === true) classes.push("blass");
  if (segment.strike === true) classes.push("durch");
  if (bg !== undefined) {
    classes.push("flaeche");
    if (segment.underline === true) classes.push("ende");
    else if (continuesBelow(piece, below)) classes.push("weiter");
  }
  if (classes.length === 0 && fg === undefined) return null;
  return { classes, ...(fg === undefined ? {} : { color: fg }), ...(bg === undefined ? {} : { background: bg }) };
}

/** Farben setzt die Seite über das DOM: Die Sicherheitsregeln verbieten style-Attribute im HTML. */
function pieceNodes(doc: Document, piece: Piece, below: readonly Piece[] | undefined): Node[] {
  const inner = cellNodes(doc, piece.segment.text);
  const style = look(piece, below);
  if (style === null) return inner;
  const span = doc.createElement("span");
  span.classList.add(...style.classes);
  if (style.color !== undefined) span.style.color = style.color;
  if (style.background !== undefined) span.style.backgroundColor = style.background;
  span.append(...inner);
  return [span];
}

/** Die Zeilen des Zeichners als Knoten für ein <pre>. */
export function lineNodes(doc: Document, lines: readonly string[]): Node[] {
  const placed = lines.map(pieces);
  const nodes: Node[] = [];
  placed.forEach((line, index) => {
    if (index > 0) nodes.push(doc.createTextNode("\n"));
    for (const piece of line) nodes.push(...pieceNodes(doc, piece, placed[index + 1]));
  });
  return nodes;
}
