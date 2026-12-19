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

/** Farben setzt die Seite über das DOM: Die Sicherheitsregeln verbieten style-Attribute im HTML. */
function segmentNodes(doc: Document, segment: AnsiSegment): Node[] {
  const inner = cellNodes(doc, segment.text);
  const styled =
    segment.bold === true || segment.dim === true || segment.strike === true || segment.inverse === true || segment.fg !== undefined || segment.bg !== undefined;
  if (!styled) return inner;
  const span = doc.createElement("span");
  if (segment.bold === true) span.classList.add("fett");
  if (segment.dim === true) span.classList.add("blass");
  if (segment.strike === true) span.classList.add("durch");
  let { fg, bg } = segment;
  if (segment.inverse === true) [fg, bg] = [bg ?? BACKGROUND, fg ?? FOREGROUND];
  if (fg !== undefined) span.style.color = fg;
  if (bg !== undefined) span.style.backgroundColor = bg;
  span.append(...inner);
  return [span];
}

/** Die Zeilen des Zeichners als Knoten für ein <pre>. */
export function lineNodes(doc: Document, lines: readonly string[]): Node[] {
  const nodes: Node[] = [];
  lines.forEach((line, index) => {
    if (index > 0) nodes.push(doc.createTextNode("\n"));
    for (const segment of parseAnsi(line)) nodes.push(...segmentNodes(doc, segment));
  });
  return nodes;
}
