import {
  addDays,
  dayAt,
  dayParts,
  daysBetween,
  makeDay,
  wallClock,
  WEEKDAYS_SHORT_DE,
  weekTitle,
  type CalendarEntry,
  type Day,
} from "@heypi/core";
import { placeSideBySide, stackBars } from "./layout";

/** Ohne frühere oder spätere Termine zeigt das Raster 7 bis 20 Uhr. */
export const DEFAULT_FIRST_HOUR = 7;
export const DEFAULT_LAST_HOUR = 20;
/** Kurze Termine dürfen bis zu so lang aussehen, damit ihr Titel lesbar bleibt – aber nie bis in den nächsten Termin. */
const MIN_VISIBLE_MINUTES = 30;
const DAY_MINUTES = 24 * 60;
const DAY_MS = 86_400_000;

export interface DayColumn {
  readonly day: Day;
  /** z. B. „Di 8.12.“ */
  readonly label: string;
  readonly today: boolean;
  readonly past: boolean;
}

export interface AllDayBar {
  readonly entry: CalendarEntry;
  /** Erste und letzte Spalte (0 = Montag), einschließlich. */
  readonly first: number;
  readonly last: number;
  readonly row: number;
  readonly continuesBefore: boolean;
  readonly continuesAfter: boolean;
  readonly past: boolean;
}

export interface TimedBlock {
  readonly entry: CalendarEntry;
  readonly column: number;
  /** Minuten seit Mitternacht des Tages; über Mitternacht hinaus abgeschnitten. */
  readonly startMinute: number;
  readonly endMinute: number;
  readonly lane: number;
  readonly lanes: number;
  /** „8:00–9:30“ */
  readonly time: string;
  readonly continuesBefore: boolean;
  readonly continuesAfter: boolean;
  readonly past: boolean;
  /**
   * Bis hierhin wird gezeichnet: mindestens bis zum Ende, ein kurzer Termin bis zu MIN_VISIBLE_MINUTES lang –
   * höchstens bis dort, wo an diesem Tag der nächste Termin beginnt. So decken sich nie zwei Termine.
   */
  readonly drawEndMinute: number;
}

export interface WeekView {
  readonly monday: Day;
  /** „KW 50 · 7.–13. Dezember 2026“ */
  readonly title: string;
  readonly days: readonly DayColumn[];
  readonly allDay: readonly AllDayBar[];
  readonly allDayRows: number;
  readonly timed: readonly TimedBlock[];
  /** Das Raster reicht von firstHour:00 bis lastHour:00. */
  readonly firstHour: number;
  readonly lastHour: number;
  /** Jetzt-Linie, wenn heute in dieser Woche liegt. */
  readonly now: { readonly column: number; readonly minute: number } | null;
}

/** „8:00“ – Stunde ohne führende Null, wie man sie spricht. */
export function clockText(hour: number, minute: number): string {
  return `${hour}:${String(minute).padStart(2, "0")}`;
}

function dayLabel(day: Day, index: number): string {
  const [, month, date] = dayParts(day);
  return `${WEEKDAYS_SHORT_DE[index]} ${date}.${month}.`;
}

interface Moment {
  readonly day: Day;
  readonly minute: number;
}

function moment(epochMs: number, zone: string): Moment {
  const wall = wallClock(epochMs, zone);
  return { day: makeDay(wall.year, wall.month, wall.day), minute: wall.hour * 60 + wall.minute };
}

export interface WeekOptions {
  /** Raster über den ganzen Tag (0–24 Uhr), z. B. wenn der Monitor darin scrollt. */
  readonly fullDay?: boolean;
}

/** Rechnet die Termine einer Woche (ab Montag) in Spalten, Zeilen und Minuten um. */
export function buildWeek(
  monday: Day,
  entries: readonly CalendarEntry[],
  zone: string,
  nowMs: number,
  options: WeekOptions = {},
): WeekView {
  const today = dayAt(nowMs, zone);
  const days = Array.from({ length: 7 }, (_, index): DayColumn => {
    const day = addDays(monday, index);
    return { day, label: dayLabel(day, index), today: day === today, past: day < today };
  });

  const bars: { entry: CalendarEntry; first: number; last: number; past: boolean; firstDay: Day; lastDay: Day }[] = [];
  const pieces: Omit<TimedBlock, "lane" | "lanes" | "drawEndMinute">[] = [];

  for (const entry of entries) {
    if (entry.ganztags) {
      const lastDay = addDays(entry.ende, -1) < entry.beginn ? entry.beginn : addDays(entry.ende, -1);
      bars.push({ entry, first: 0, last: 0, past: entry.ende <= today, firstDay: entry.beginn, lastDay });
      continue;
    }
    const startMs = Date.parse(entry.beginn);
    const endMs = Math.max(startMs, Date.parse(entry.ende));
    const start = moment(startMs, zone);
    const end = moment(endMs, zone);
    // Endet ein Termin um Mitternacht, gehört der Folgetag nicht mehr dazu.
    const lastDay = end.minute === 0 && end.day > start.day ? addDays(end.day, -1) : end.day;
    if (endMs - startMs >= DAY_MS) {
      // Mehrtägige Termine mit Uhrzeit stehen wie bei Google oben bei den ganztägigen.
      bars.push({ entry, first: 0, last: 0, past: endMs <= nowMs, firstDay: start.day, lastDay });
      continue;
    }
    const time = `${clockText(Math.floor(start.minute / 60), start.minute % 60)}–${clockText(Math.floor(end.minute / 60), end.minute % 60)}`;
    for (let day = start.day; day <= lastDay; day = addDays(day, 1)) {
      const column = daysBetween(monday, day);
      if (column < 0 || column > 6) continue;
      const continuesBefore = day > start.day;
      const continuesAfter = day < lastDay;
      const startMinute = continuesBefore ? 0 : start.minute;
      const endMinute = continuesAfter ? DAY_MINUTES : day === end.day ? end.minute : DAY_MINUTES;
      pieces.push({ entry, column, startMinute, endMinute, time, continuesBefore, continuesAfter, past: endMs <= nowMs });
    }
  }

  // Ganztägige Balken auf die Woche zuschneiden und übereinander stapeln.
  const visibleBars = bars
    .map((bar) => ({ ...bar, first: daysBetween(monday, bar.firstDay), last: daysBetween(monday, bar.lastDay) }))
    .filter((bar) => bar.last >= 0 && bar.first <= 6)
    .map((bar) => ({ ...bar, first: Math.max(0, bar.first), last: Math.min(6, bar.last), before: bar.first < 0, after: bar.last > 6 }));
  const stacked = stackBars(visibleBars, (bar) => bar);
  const allDay = stacked.placed.map(
    ({ item, row }): AllDayBar => ({
      entry: item.entry,
      first: item.first,
      last: item.last,
      row,
      continuesBefore: item.before,
      continuesAfter: item.after,
      past: item.past,
    }),
  );

  // Stundenbereich: 7–20 Uhr, bei früheren oder späteren Terminen der Woche entsprechend mehr.
  let firstHour = DEFAULT_FIRST_HOUR;
  let lastHour = DEFAULT_LAST_HOUR;
  for (const piece of pieces) {
    if (!piece.continuesBefore) firstHour = Math.min(firstHour, Math.floor(piece.startMinute / 60));
    const visibleEnd = Math.max(piece.endMinute, Math.min(DAY_MINUTES, piece.startMinute + MIN_VISIBLE_MINUTES));
    lastHour = Math.max(lastHour, Math.ceil(visibleEnd / 60));
  }
  firstHour = options.fullDay === true ? 0 : Math.max(0, firstHour);
  lastHour = options.fullDay === true ? 24 : Math.min(24, Math.max(lastHour, firstHour + 1));
  const gridStart = firstHour * 60;

  const timed: TimedBlock[] = [];
  for (let column = 0; column < 7; column++) {
    const ofDay = pieces
      .filter((piece) => piece.column === column)
      .map((piece) => ({ ...piece, startMinute: Math.max(piece.startMinute, gridStart) }))
      .filter((piece) => piece.endMinute >= piece.startMinute);
    // Nebeneinander steht nur, was sich zeitlich überschneidet; ein Termin ohne Dauer zählt als eine Minute.
    const placed = placeSideBySide(ofDay, (piece) => ({ start: piece.startMinute, end: Math.max(piece.endMinute, piece.startMinute + 1) }));
    const starts = ofDay.map((piece) => piece.startMinute).sort((a, b) => a - b);
    for (const { item, lane, lanes } of placed) {
      const next = starts.find((start) => start > item.startMinute) ?? DAY_MINUTES;
      const drawEndMinute = Math.max(item.endMinute, Math.min(item.startMinute + MIN_VISIBLE_MINUTES, next, DAY_MINUTES));
      timed.push({ ...item, lane, lanes, drawEndMinute });
    }
  }

  const todayColumn = daysBetween(monday, today);
  const nowMinute = moment(nowMs, zone).minute;
  return {
    monday,
    title: weekTitle(monday),
    days,
    allDay,
    allDayRows: stacked.rows,
    timed,
    firstHour,
    lastHour,
    now: todayColumn >= 0 && todayColumn <= 6 ? { column: todayColumn, minute: nowMinute } : null,
  };
}
