/**
 * Kalendertage als „JJJJ-MM-TT“, ohne Uhrzeit und ohne Zeitzone. Gerechnet wird über Tage seit 1970,
 * damit Zeitumstellungen keine Rolle spielen.
 */
export type Day = string;

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export const MONTHS_DE = [
  "Januar",
  "Februar",
  "März",
  "April",
  "Mai",
  "Juni",
  "Juli",
  "August",
  "September",
  "Oktober",
  "November",
  "Dezember",
] as const;

/** Montag zuerst, wie die Woche auf dem Monitor. */
export const WEEKDAYS_SHORT_DE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"] as const;

function pad(value: number, length = 2): string {
  return String(value).padStart(length, "0");
}

export function makeDay(year: number, month: number, day: number): Day {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

/** Jahr, Monat (1–12) und Tag eines gültigen Tages. */
export function dayParts(day: Day): readonly [number, number, number] {
  const match = DAY_PATTERN.exec(day);
  if (match === null) throw new RangeError(`Kein Tag im Format JJJJ-MM-TT: ${day}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** Gibt es den Tag wirklich (kein 31. April)? */
export function isDay(value: string): boolean {
  const match = DAY_PATTERN.exec(value);
  if (match === null) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function toEpochDay(day: Day): number {
  const [year, month, date] = dayParts(day);
  return Math.round(Date.UTC(year, month - 1, date) / MS_PER_DAY);
}

function fromEpochDay(epochDay: number): Day {
  const date = new Date(epochDay * MS_PER_DAY);
  return makeDay(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

export function addDays(day: Day, count: number): Day {
  return fromEpochDay(toEpochDay(day) + count);
}

/** Wie viele Tage von `from` bis `to` (negativ, wenn `to` früher liegt). */
export function daysBetween(from: Day, to: Day): number {
  return toEpochDay(to) - toEpochDay(from);
}

/** 0 = Montag … 6 = Sonntag. */
export function weekday(day: Day): number {
  // Der 1. Januar 1970 war ein Donnerstag (Index 3).
  return (((toEpochDay(day) + 3) % 7) + 7) % 7;
}

export function mondayOf(day: Day): Day {
  return addDays(day, -weekday(day));
}

/** ISO-Kalenderwoche: Die Woche gehört zu dem Jahr, in dem ihr Donnerstag liegt. */
export function isoWeek(day: Day): { readonly year: number; readonly week: number } {
  const thursday = addDays(day, 3 - weekday(day));
  const [year] = dayParts(thursday);
  return { year, week: Math.floor(daysBetween(makeDay(year, 1, 1), thursday) / 7) + 1 };
}

/** Kopfzeile der Woche ab `monday`, z. B. „KW 50 · 7.–13. Dezember 2026“. */
export function weekTitle(monday: Day): string {
  const sunday = addDays(monday, 6);
  const [year1, month1, day1] = dayParts(monday);
  const [year2, month2, day2] = dayParts(sunday);
  let range: string;
  if (year1 !== year2) range = `${day1}. ${MONTHS_DE[month1 - 1]} ${year1} – ${day2}. ${MONTHS_DE[month2 - 1]} ${year2}`;
  else if (month1 !== month2) range = `${day1}. ${MONTHS_DE[month1 - 1]} – ${day2}. ${MONTHS_DE[month2 - 1]} ${year2}`;
  else range = `${day1}.–${day2}. ${MONTHS_DE[month2 - 1]} ${year2}`;
  return `KW ${isoWeek(monday).week} · ${range}`;
}
