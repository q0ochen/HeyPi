// Text-Ansicht des Monitors: die Woche als Zeilen. Zeichnet für das Terminal (`heypi-monitor text`, auch per SSH)
// und für die Konsole am Fernseher (`/konsole`, im Browser). Nur Rechnen, keine Ein- und Ausgabe.
import { addDays, dayParts, weekday, WEEKDAYS_SHORT_DE, weekTitle, type Day } from "../calendar/dates";
import type { CalendarEntry, CalendarInfo, CalendarResponse } from "../calendar/types";
import { dayAt, startOfDay, wallClock } from "../calendar/zone";
import { textColorOn } from "../colors";

/** none: ohne Farben (Pipe, NO_COLOR) · 256: Palette, die fast jedes Terminal kann · truecolor: genaue Farben. */
export type ColorMode = "none" | "256" | "truecolor";

export interface TextView {
  readonly monday: Day;
  /** null: noch nicht geladen. */
  readonly calendar: CalendarResponse | null;
  /**
   * Die Zeile unter dem Kalender: die Musik („▶ Titel – Künstler“) oder, an der Konsole, das Wetter.
   * Mehrere Fassungen von ausführlich bis knapp: Es gilt die erste, die in die Zeile passt.
   */
  readonly music: string | readonly string[];
  /** Antwort oder Hinweis statt der Tastenhilfe. */
  readonly note: string | null;
  /** Musikwunsch, der gerade getippt wird; null: keiner. */
  readonly prompt: string | null;
  readonly nowMs: number;
  readonly zone: string;
  readonly width: number;
  /** Zeilen des Fensters; null: so viele wie nötig (einmal ausgeben). */
  readonly height: number | null;
  /** Erste sichtbare Zeile, wenn nicht alles passt; null: oben bzw. in der laufenden Woche ab heute. */
  readonly offset: number | null;
  readonly color: ColorMode;
  /** false: einmal ausgeben, ohne Tastenhilfe. */
  readonly interactive: boolean;
  /**
   * Für den Fernseher: im Raster die Zeit über dem Titel und der Titel auf bis zu zwei Zeilen umgebrochen
   * (mit einer Leerzeile zwischen den Terminen, solange es passt). Die letzte Zeile eines farbigen Termins ist
   * unterstrichen: Dort zeichnet die Konsole den Trennstrich zum nächsten. Ohne: eine Zeile je Termin.
   */
  readonly stacked?: boolean;
  /** So viele Wochen ab `monday` zeigt die Liste (Standard 1); 2 am Fernseher, damit es am Wochenende weitergeht. */
  readonly listWeeks?: 1 | 2;
  /**
   * Für den Fernseher: In der Liste bricht ein langer Titel unter seinem Anfang um (bis zu vier Zeilen), statt
   * abgeschnitten zu werden – die Zeitspanne bleibt frei davor.
   */
  readonly listWrap?: boolean;
  /** Steht rechts in der Zeile über die Musik, z. B. „Stand 14:27“. */
  readonly corner?: string | null;
  /**
   * Ausgeblendete Kalender (Indizes in `calendar.kalender`): Sie fehlen in der Legende, vorn steht blass „□ ohne …“.
   * Die Termine filtert der Aufrufer.
   */
  readonly hidden?: readonly number[];
}

export interface RenderedView {
  readonly lines: string[];
  /** Die tatsächlich erste sichtbare Zeile – von hier aus blättern ↑ und ↓. */
  readonly offset: number;
}

/** Status der Musik, wie ihn `GET /api/status` liefert. */
export interface StatusLike {
  readonly musik: {
    readonly erreichbar: boolean;
    readonly zustand: string;
    readonly titel: string | null;
    readonly kuenstler: string | null;
    readonly fehler?: string;
  };
}

/** Tastenhilfe, von ausführlich bis knapp – genommen wird die erste, die in die Zeile passt. */
export const KEY_HINTS = [
  "←/→ Woche · t heute · r neu laden · Leertaste Pause/Weiter · > nächstes Lied · / Musikwunsch · q Ende",
  "←/→ Woche · t heute · r neu · Leertaste Pause · > Lied · / Wunsch · q Ende",
  "←/→ Woche · t heute · Leertaste Pause · q Ende",
  "←/→ · t · q Ende",
] as const;
/** Schmaler als so viele Zeichen je Tag: Termine untereinander statt sieben Spalten. */
export const MIN_COLUMN = 12;
/** Für sieben Spalten braucht das Fenster so viele Zeilen. */
const MIN_GRID_HEIGHT = 12;
const NOW_COLOR = "#ff6b6b";
const WHITE = "#ffffff";

interface Style {
  readonly fg?: string | undefined;
  readonly bg?: string | undefined;
  readonly bold?: boolean;
  readonly dim?: boolean;
  readonly strike?: boolean;
  readonly inverse?: boolean;
  /** Unterstrichen (SGR 4): am Fernseher die letzte Zeile eines Termins – die Konsole zeichnet darunter einen Trennstrich. */
  readonly underline?: boolean;
}

const LEVELS = [0, 95, 135, 175, 215, 255];

function nearestLevel(value: number): number {
  let best = 0;
  for (let index = 1; index < LEVELS.length; index++) {
    if (Math.abs(LEVELS[index] - value) < Math.abs(LEVELS[best] - value)) best = index;
  }
  return best;
}

/** Nächste Farbe der 256er-Palette (Würfel 6×6×6 oder Graustufe) für Terminals ohne genaue Farben. */
export function ansi256(hex: string): number {
  const value = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  const [ri, gi, bi] = [nearestLevel(r), nearestLevel(g), nearestLevel(b)];
  const cube = (LEVELS[ri] - r) ** 2 + (LEVELS[gi] - g) ** 2 + (LEVELS[bi] - b) ** 2;
  const grayIndex = Math.min(23, Math.max(0, Math.round(((r + g + b) / 3 - 8) / 10)));
  const gray = 8 + 10 * grayIndex;
  const grayDistance = (gray - r) ** 2 + (gray - g) ** 2 + (gray - b) ** 2;
  return grayDistance < cube ? 232 + grayIndex : 16 + 36 * ri + 6 * gi + bi;
}

function colorCode(hex: string, layer: 38 | 48, mode: ColorMode): string {
  if (mode === "256") return `${layer};5;${ansi256(hex)}`;
  const value = Number.parseInt(hex.slice(1), 16);
  return `${layer};2;${(value >> 16) & 255};${(value >> 8) & 255};${value & 255}`;
}

function paint(text: string, style: Style, mode: ColorMode): string {
  if (mode === "none" || text === "") return text;
  const codes: string[] = [];
  if (style.bold === true) codes.push("1");
  if (style.dim === true) codes.push("2");
  if (style.underline === true) codes.push("4");
  if (style.inverse === true) codes.push("7");
  if (style.strike === true) codes.push("9");
  if (style.fg !== undefined) codes.push(colorCode(style.fg, 38, mode));
  if (style.bg !== undefined) codes.push(colorCode(style.bg, 48, mode));
  return codes.length === 0 ? text : `\u001b[${codes.join(";")}m${text}\u001b[0m`;
}

function calendarColor(info: CalendarInfo | undefined): string | undefined {
  return info !== undefined && /^#[0-9a-f]{6}$/i.test(info.farbe) ? info.farbe : undefined;
}

const graphemes = new Intl.Segmenter("de", { granularity: "grapheme" });
// Doppelt breit im Terminal: ostasiatische Schrift und Emoji.
const WIDE =
  /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]|\p{Emoji_Presentation}|\ufe0f/u;

/**
 * Termintitel kommen von außen: Steuerzeichen (auch ESC) und Richtungszeichen fliegen raus, damit kein Titel das
 * Terminal steuern kann. Leerraum wird zu einem Leerzeichen.
 */
export function cleanText(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
}

function graphemeWidth(segment: string): number {
  return WIDE.test(segment) ? 2 : 1;
}

/** Breite in Terminal-Spalten. */
export function textWidth(text: string): number {
  let width = 0;
  for (const { segment } of graphemes.segment(text)) width += graphemeWidth(segment);
  return width;
}

/** Genau `width` Spalten: zu lang → gekürzt mit „…“, zu kurz → mit Leerzeichen aufgefüllt. */
export function fit(text: string, width: number): string {
  if (width <= 0) return "";
  const total = textWidth(text);
  if (total <= width) return text + " ".repeat(width - total);
  let result = "";
  let used = 0;
  for (const { segment } of graphemes.segment(text)) {
    const next = graphemeWidth(segment);
    if (used + next > width - 1) break;
    result += segment;
    used += next;
  }
  return `${result}…${" ".repeat(width - 1 - used)}`;
}

/** Das Ende von `text` in höchstens `width` Spalten (für das Eingabefeld: man sieht, was man gerade tippt). */
function tail(text: string, width: number): string {
  if (textWidth(text) <= width) return text;
  const parts = [...graphemes.segment(text)].map(({ segment }) => segment);
  let result = "";
  let used = 1;
  for (let index = parts.length - 1; index >= 0; index--) {
    const next = graphemeWidth(parts[index]);
    if (used + next > width) break;
    result = parts[index] + result;
    used += next;
  }
  return `…${result}`;
}

function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

/** Uhrzeit „HH:MM“ in der Zeitzone des Kalenders. */
export function clockTime(epochMs: number, zone: string): string {
  const wall = wallClock(epochMs, zone);
  return `${twoDigits(wall.hour)}:${twoDigits(wall.minute)}`;
}

function shortDate(day: Day): string {
  const [, month, date] = dayParts(day);
  return `${date}.${month}.`;
}

/** Zeile über die Musik. */
export function musicLine(status: StatusLike | null): string {
  if (status === null) return "Verbinde mit HeyPi …";
  const { musik } = status;
  if (!musik.erreichbar) return cleanText(musik.fehler ?? "Music Assistant antwortet gerade nicht.");
  const title = musik.titel === null ? null : musik.kuenstler === null ? musik.titel : `${musik.titel} – ${musik.kuenstler}`;
  if (title === null || (musik.zustand !== "playing" && musik.zustand !== "paused")) return "Keine Musik";
  return musik.zustand === "playing" ? `▶ ${cleanText(title)}` : `Pause: ${cleanText(title)}`;
}

type Item =
  | {
      readonly kind: "entry";
      readonly entry: CalendarEntry;
      /** Zeit vor dem Titel; null bei ganztägigen Terminen. */
      readonly label: string | null;
      readonly past: boolean;
      readonly ongoing: boolean;
    }
  | { readonly kind: "now"; readonly label: string };

/**
 * Was an einem Tag steht: erst Ganztägiges, dann nach Beginn; heute mit der Jetzt-Linie an ihrem Platz.
 * `ranges`: Zeiten als „10:00–11:00“ (in der Liste); sonst nur der Beginn (in den schmalen Spalten).
 */
function dayItems(day: Day, entries: readonly CalendarEntry[], zone: string, nowMs: number, ranges: boolean): Item[] {
  const today = dayAt(nowMs, zone);
  const dayStart = startOfDay(day, zone);
  const dayEnd = startOfDay(addDays(day, 1), zone);
  const items: Item[] = entries
    .filter((entry) => entry.ganztags && entry.beginn <= day && day < entry.ende)
    .sort((a, b) => a.kalender - b.kalender || a.titel.localeCompare(b.titel, "de"))
    .map((entry) => ({ kind: "entry", entry, label: null, past: day < today, ongoing: false }));
  const timed = entries
    .filter((entry) => !entry.ganztags)
    .map((entry) => ({ entry, start: Date.parse(entry.beginn), end: Date.parse(entry.ende) }))
    .filter(({ start, end }) => (start < dayEnd && end > dayStart) || (start === end && start >= dayStart && start < dayEnd))
    .sort((a, b) => a.start - b.start || a.end - b.end || a.entry.titel.localeCompare(b.entry.titel, "de"));
  const clock = (epochMs: number) => (epochMs === dayEnd ? "24:00" : clockTime(epochMs, zone));
  let nowPlaced = day !== today;
  for (const { entry, start, end } of timed) {
    if (!nowPlaced && start > nowMs) {
      items.push({ kind: "now", label: clockTime(nowMs, zone) });
      nowPlaced = true;
    }
    let label: string;
    if (start < dayStart) label = end < dayEnd ? `bis ${clock(end)}` : "…";
    else if (!ranges || end === start) label = clock(start);
    else label = end > dayEnd ? `ab ${clock(start)}` : `${clock(start)}–${clock(end)}`;
    items.push({ kind: "entry", entry, label, past: end <= nowMs, ongoing: start <= nowMs && nowMs < end });
  }
  if (!nowPlaced) items.push({ kind: "now", label: clockTime(nowMs, zone) });
  return items;
}

type EntryItem = Extract<Item, { readonly kind: "entry" }>;

function nowLine(label: string, width: number, mode: ColorMode): string {
  const text = `─ ${label} `;
  return paint(fit(text + "─".repeat(Math.max(0, width - textWidth(text))), width), { fg: NOW_COLOR, bold: true }, mode);
}

/**
 * Eine Zeile eines Termins in `width` Spalten; `body` ohne den Rand links. `last`: die letzte Zeile des Termins im Raster
 * des Fernsehers – unterstrichen, damit die Konsole den Trennstrich zum nächsten zieht (nur auf der Farbfläche).
 */
function entryLine(body: string, item: EntryItem, width: number, info: readonly CalendarInfo[], mode: ColorMode, bold: boolean, last = false): string {
  if (mode === "none") return fit(` ${body}`, width);
  const { entry } = item;
  const own = calendarColor(info[entry.kalender]);
  if (entry.abgesagt || item.past) {
    // Wie am Browser-Monitor: Vergangenes gedimmt, Abgesagtes durchgestrichen (nur der Text, nicht die Leerstellen);
    // der Rand zeigt den Kalender.
    const shown = fit(body, width - 1);
    const text = shown.replace(/ +$/, "");
    // Eingerückte Folgezeilen (Liste am Fernseher): Die Leerstellen vorn bleiben ohne Strich.
    const indent = text.length - text.trimStart().length;
    return (
      paint("▌", { fg: own }, mode) +
      text.slice(0, indent) +
      paint(text.slice(indent), { dim: true, strike: entry.abgesagt }, mode) +
      shown.slice(text.length)
    );
  }
  return paint(fit(` ${body}`, width), { fg: own === undefined ? WHITE : textColorOn(own), bg: own, bold, inverse: own === undefined, underline: last }, mode);
}

function renderItem(item: Item, width: number, info: readonly CalendarInfo[], mode: ColorMode): string {
  if (item.kind === "now") return nowLine(item.label, width, mode);
  const title = cleanText(item.entry.titel) || "(ohne Titel)";
  // Abgelehnt: durchgestrichen und mit ✗ – das Kreuz auch für Terminals, die nicht durchstreichen können.
  const body = `${item.entry.abgesagt ? "✗ " : ""}${item.label === null ? "" : `${item.label} `}${title}`;
  return entryLine(body, item, width, info, mode, item.ongoing);
}

/** Höchstens so viele Zeilen je Titel im Raster des Fernsehers. */
const TITLE_LINES = 2;

/** Höchstens so viele Zeilen je Titel in der Liste des Fernsehers – genug für fast jeden Titel ganz. */
const LIST_TITLE_LINES = 4;

/** Die ersten Zeichen von `text`, die in `width` Spalten passen. */
function head(text: string, width: number): string {
  let result = "";
  let used = 0;
  for (const { segment } of graphemes.segment(text)) {
    const next = graphemeWidth(segment);
    if (used + next > width) break;
    result += segment;
    used += next;
  }
  return result;
}

/**
 * Bricht `text` in Zeilen von höchstens `width` Spalten: an Leerstellen und nach „-“ oder „/“; ein zu langes Wort wird
 * mit „-“ getrennt. Braucht es mehr als `most` Zeilen, endet die letzte mit „…“.
 */
export function wrap(text: string, width: number, most: number): string[] {
  if (width <= 0 || most <= 0) return [];
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ").filter((part) => part !== "")) {
    // Teile eines Wortes hängen ohne Leerstelle aneinander: „Holzmarkt/“ + „Bamberg“.
    word.split(/(?<=[-/])(?=.)/u).forEach((piece, index) => {
      const joined = line === "" ? piece : `${line}${index === 0 ? " " : ""}${piece}`;
      if (textWidth(joined) <= width) {
        line = joined;
        return;
      }
      if (line !== "") lines.push(line);
      line = piece;
      while (textWidth(line) > width) {
        // Mindestens ein Zeichen je Zeile, auch wenn es breiter ist als die Spalte (Emoji in einer Spalte).
        const cut = head(line, width >= 2 ? width - 1 : width) || ([...graphemes.segment(line)][0]?.segment ?? line);
        const rest = line.slice(cut.length);
        lines.push(width >= 2 && rest !== "" ? `${cut}-` : cut);
        line = rest;
      }
    });
  }
  if (line !== "") lines.push(line);
  if (lines.length <= most) return lines;
  return [...lines.slice(0, most - 1), fit(lines.slice(most - 1).join(" "), width).trimEnd()];
}

/**
 * Ein Termin über mehrere Zeilen (Fernseher): erst die Zeit, darunter fett der Titel; Ganztägiges nur mit Titel.
 * Die letzte Zeile ist unterstrichen: Dort zieht die Konsole den Trennstrich zum nächsten Termin.
 */
function stackedItem(item: Item, width: number, info: readonly CalendarInfo[], mode: ColorMode): string[] {
  if (item.kind === "now") return [nowLine(item.label, width, mode)];
  const cross = item.entry.abgesagt ? "✗ " : "";
  const title = cleanText(item.entry.titel) || "(ohne Titel)";
  const room = width - 1;
  const texts = item.label === null ? wrap(cross + title, room, TITLE_LINES) : [cross + item.label, ...wrap(title, room, TITLE_LINES)];
  return texts.map((text, index) =>
    entryLine(text, item, width, info, mode, item.ongoing || (item.label !== null && index > 0), index === texts.length - 1),
  );
}

/**
 * Ein Termin der Liste. Mit `wrapTitles` (Fernseher) bricht ein langer Titel um; die Folgezeilen beginnen unter dem
 * Titel, nicht unter der Zeitspanne. Ohne: eine Zeile, zu Langes endet mit „…“.
 */
function listItem(item: Item, width: number, info: readonly CalendarInfo[], mode: ColorMode, wrapTitles: boolean): string[] {
  if (!wrapTitles || item.kind === "now") return [renderItem(item, width, info, mode)];
  const title = cleanText(item.entry.titel) || "(ohne Titel)";
  const lead = `${item.entry.abgesagt ? "✗ " : ""}${item.label === null ? "" : `${item.label} `}`;
  const room = width - 1 - textWidth(lead);
  if (room < 8) return [renderItem(item, width, info, mode)];
  const indent = " ".repeat(textWidth(lead));
  return wrap(title, room, LIST_TITLE_LINES).map((part, index) =>
    entryLine(`${index === 0 ? lead : indent}${part}`, item, width, info, mode, item.ongoing),
  );
}

function weekDays(monday: Day): Day[] {
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}

function plural(count: number): string {
  return count === 1 ? "1 Zeile" : `${count} Zeilen`;
}

/**
 * Sichtbarer Ausschnitt von `body` in `rows` Zeilen. Passt nicht alles, zeigt je eine Zeile oben und unten,
 * wie viel noch fehlt; `offset` ist dann die erste sichtbare Zeile. Ohne eigenes Blättern beginnt der Ausschnitt
 * bei `home` (in der Liste: heute) – auch wenn unten dann Platz bleibt.
 */
function viewport(
  body: readonly string[],
  rows: number | null,
  offset: number | null,
  home: number,
  blank: string,
  indicator: (text: string) => string,
): RenderedView {
  if (rows === null || body.length <= rows) {
    const lines = [...body];
    while (rows !== null && lines.length < rows) lines.push(blank);
    return { lines, offset: 0 };
  }
  if (rows < 3) {
    const start = Math.min(Math.max(0, offset ?? home), body.length - rows);
    return { lines: body.slice(start, start + rows), offset: start };
  }
  // Ganz unten steht oben ein Hinweis, aber unten keiner: Dann passen rows - 1 Zeilen.
  const start = Math.min(Math.max(0, offset ?? home), Math.max(body.length - rows + 1, home));
  let count = start > 0 ? rows - 1 : rows;
  const more = start + count < body.length;
  if (more) count -= 1;
  const lines: string[] = [];
  if (start > 0) lines.push(indicator(`▲ noch ${plural(start)} · ↑`));
  lines.push(...body.slice(start, start + count));
  if (more) lines.push(indicator(`▼ noch ${plural(body.length - start - count)} · ↓`));
  while (lines.length < rows) lines.push(blank);
  return { lines, offset: start };
}

function gridLines(view: TextView, width: number, rows: number | null, entries: readonly CalendarEntry[], info: readonly CalendarInfo[]): RenderedView {
  const columnWidth = Math.floor((width - 8) / 7);
  const inner = columnWidth * 7 + 6;
  const days = weekDays(view.monday);
  const today = dayAt(view.nowMs, view.zone);
  const mode = view.color;
  const line = (left: string, middle: string, right: string) =>
    paint(left + days.map(() => "─".repeat(columnWidth)).join(middle) + right, { dim: true }, mode);
  const bar = paint("│", { dim: true }, mode);
  const header =
    bar +
    days
      .map((day, index) =>
        paint(fit(` ${WEEKDAYS_SHORT_DE[index]} ${shortDate(day)}`, columnWidth), day === today ? { bold: true, inverse: true } : { bold: true }, mode),
      )
      .join(bar) +
    bar;
  const empty = " ".repeat(columnWidth);
  const stacked = view.stacked === true;
  // Übereinander ist Platz für Zeitspannen; in einer Zeile nur für den Beginn.
  const items = days.map((day) => dayItems(day, entries, view.zone, view.nowMs, stacked));
  let columns: string[][];
  if (stacked) {
    const blocks = items.map((list) => list.map((item) => stackedItem(item, columnWidth, info, mode)));
    // Mit Luft zwischen den Terminen, solange die ganze Woche so ins Fenster passt; sonst dicht.
    const airy = blocks.map((list) => list.flatMap((block, index) => (index === 0 ? block : [empty, ...block])));
    const fits = rows === null || Math.max(0, ...airy.map((cells) => cells.length)) <= rows;
    columns = fits ? airy : blocks.map((list) => list.flat());
  } else {
    columns = items.map((list) => list.map((item) => renderItem(item, columnWidth, info, mode)));
  }
  const height = Math.max(1, ...columns.map((cells) => cells.length));
  const body = Array.from({ length: height }, (_, row) => bar + columns.map((cells) => cells[row] ?? empty).join(bar) + bar);
  const blank = bar + columns.map(() => empty).join(bar) + bar;
  const shown = viewport(body, rows, view.offset, 0, blank, (text) => bar + paint(fit(` ${text}`, inner), { dim: true }, mode) + bar);
  return { lines: [line("┌", "┬", "┐"), header, line("├", "┼", "┤"), ...shown.lines, line("└", "┴", "┘")], offset: shown.offset };
}

function agendaLines(view: TextView, width: number, rows: number | null, entries: readonly CalendarEntry[], info: readonly CalendarInfo[]): RenderedView {
  const today = dayAt(view.nowMs, view.zone);
  const mode = view.color;
  const body: string[] = [];
  let home = 0;
  for (let week = 0; week < (view.listWeeks ?? 1); week++) {
    const monday = addDays(view.monday, 7 * week);
    if (week > 0) {
      const lead = `── ${weekTitle(monday)} `;
      body.push(paint(fit(lead + "─".repeat(Math.max(0, width - textWidth(lead))), width), { dim: true }, mode));
    }
    weekDays(monday).forEach((day, index) => {
      // Ab heute nur, wenn heute in der gewählten Woche liegt – nicht, wenn man eine Woche zurückgeblättert hat.
      if (day === today && week === 0) home = body.length;
      const heading = `${WEEKDAYS_SHORT_DE[index]} ${shortDate(day)}${day === today ? " · heute" : ""}`;
      body.push(paint(fit(heading, width), day === today ? { bold: true, inverse: true } : { bold: true }, mode));
      const items = dayItems(day, entries, view.zone, view.nowMs, true);
      const free = items.every((item) => item.kind === "now");
      if (free) body.push(paint(fit("  –", width), { dim: true }, mode));
      for (const item of items) {
        if (free && item.kind === "now") continue;
        for (const line of listItem(item, width - 2, info, mode, view.listWrap === true)) body.push(`  ${line}`);
      }
    });
  }
  // In der laufenden Woche ab heute: Das Wichtigste steht oben, auch im kleinen Fenster.
  return viewport(body, rows, view.offset, home, "", (text) => paint(fit(text, width), { dim: true }, mode));
}

function legendLine(info: readonly CalendarInfo[], width: number, mode: ColorMode, hidden: ReadonlySet<number>): string {
  const parts: { readonly text: string; readonly painted: string }[] = [];
  const away = info.filter((_calendar, index) => hidden.has(index)).map((calendar) => cleanText(calendar.name));
  if (away.length > 0) {
    const text = `□ ohne ${away.join(", ")}`;
    parts.push({ text, painted: paint(text, { dim: true }, mode) });
  }
  info.forEach((calendar, index) => {
    if (hidden.has(index)) return;
    const name = cleanText(calendar.name);
    parts.push({ text: `■ ${name}`, painted: `${paint("■", { fg: calendarColor(calendar) }, mode)} ${name}` });
  });
  let used = 0;
  let line = "";
  for (const [index, part] of parts.entries()) {
    const gap = index === 0 ? "" : "  ";
    const next = textWidth(gap + part.text);
    if (used + next > width) return line + paint(fit(" …", Math.max(0, width - used)), { dim: true }, mode);
    line += gap + part.painted;
    used += next;
  }
  return line;
}

/** Die erste Fassung, die in `width` Spalten passt; sonst die knappste (gekürzt). */
function firstFitting(variants: string | readonly string[], width: number): string {
  if (typeof variants === "string") return variants;
  return variants.find((text) => textWidth(text) <= width) ?? variants.at(-1) ?? "";
}

/** Die Zeile über die Musik bzw. das Wetter; `corner` (z. B. „Stand 14:27“) blass am rechten Rand, wenn der Platz reicht. */
function musicRow(music: string | readonly string[], corner: string | null | undefined, width: number, mode: ColorMode): string {
  const right = corner === null || corner === undefined ? "" : cleanText(corner);
  const room = width - textWidth(right) - 2;
  if (right === "" || room < 8) return fit(firstFitting(music, width), width);
  return `${fit(firstFitting(music, room), room)}  ${paint(right, { dim: true }, mode)}`;
}

/** Text links, Uhr rechts; reicht der Platz nicht, nur der Text. */
function leftRight(left: string, right: string, width: number, mode: ColorMode): string {
  const gap = width - textWidth(left) - textWidth(right);
  if (gap < 2) return paint(fit(left, width), { bold: true }, mode);
  return paint(left, { bold: true }, mode) + " ".repeat(gap) + right;
}

function promptLine(prompt: string, width: number, mode: ColorMode): string {
  const label = "Musikwunsch: ";
  const help = " · Enter spielt · Esc bricht ab";
  const room = width - textWidth(label) - 1;
  const withHelp = textWidth(prompt) + textWidth(help) <= room;
  const typed = tail(prompt, withHelp ? room - textWidth(help) : room);
  return paint(label, { bold: true }, mode) + fit(`${typed}▏${withHelp ? help : ""}`, width - textWidth(label));
}

/** Die ganze Ansicht als Zeilen: jede höchstens `width` Spalten breit, bei fester Höhe genau `height` Zeilen. */
export function renderWeek(view: TextView): RenderedView {
  const width = Math.max(20, view.width);
  const mode = view.color;
  const entries = view.calendar?.termine ?? [];
  const info = view.calendar?.kalender ?? [];
  const today = dayAt(view.nowMs, view.zone);
  const clock = `${WEEKDAYS_SHORT_DE[weekday(today)]} ${shortDate(today)} ${clockTime(view.nowMs, view.zone)}`;
  const top = leftRight(weekTitle(view.monday), clock, width, mode);
  let legend: string;
  if (info.length > 0) legend = legendLine(info, width, mode, new Set(view.hidden ?? []));
  else if (view.calendar === null) legend = paint(fit("Lade den Kalender …", width), { dim: true }, mode);
  else legend = paint(fit(view.calendar.erreichbar ? "Keine Kalender" : "Kein Kalender eingetragen: sudo heypi kalender", width), { dim: true }, mode);
  const note = view.note ?? (view.calendar?.fehler === undefined ? null : `Kalender: ${cleanText(view.calendar.fehler)}`);
  const music = musicRow(view.music, view.corner, width, mode);
  let bottom: string | null;
  if (view.prompt !== null) bottom = promptLine(view.prompt, width, mode);
  else if (note !== null) bottom = paint(fit(note, width), { bold: true }, mode);
  else if (view.interactive) bottom = paint(fit(KEY_HINTS.find((hint) => textWidth(hint) <= width) ?? KEY_HINTS[KEY_HINTS.length - 1], width), { dim: true }, mode);
  else bottom = null;
  const fixed = 3 + (bottom === null ? 0 : 1);
  const grid = Math.floor((width - 8) / 7) >= MIN_COLUMN && (view.height === null || view.height >= MIN_GRID_HEIGHT);
  const rows = view.height === null ? null : Math.max(1, view.height - fixed - (grid ? 4 : 0));
  const middle = grid ? gridLines(view, width, rows, entries, info) : agendaLines(view, width, rows, entries, info);
  const lines = [top, legend, ...middle.lines, music, ...(bottom === null ? [] : [bottom])];
  return { lines: view.height === null ? lines : lines.slice(0, view.height), offset: middle.offset };
}
