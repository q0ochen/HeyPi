import { dayParts, makeDay, type Day } from "./dates";

/** Was eine Uhr an der Wand in einer Zeitzone anzeigt. */
export interface WallClock {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

// Intl.DateTimeFormat anzulegen ist teuer; je Zeitzone genügt eines.
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let format = formatters.get(timeZone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(timeZone, format);
  }
  return format;
}

const unknownZones = new Set<string>();

/** Kennt die Laufzeit (ICU) diese Zeitzone, z. B. „Europe/Berlin“? */
export function isTimeZone(name: string): boolean {
  if (name.trim().length === 0 || unknownZones.has(name)) return false;
  try {
    formatter(name);
    return true;
  } catch {
    // Unbekannte Namen (etwa Windows-Zeitzonen aus Outlook) nicht jedes Mal neu versuchen.
    unknownZones.add(name);
    return false;
  }
}

/** Wanduhrzeit in `timeZone` zum Zeitpunkt `epochMs` (Millisekunden seit 1970, UTC). */
export function wallClock(epochMs: number, timeZone: string): WallClock {
  const values: Record<string, number> = {};
  for (const part of formatter(timeZone).formatToParts(new Date(epochMs))) {
    if (part.type !== "literal") values[part.type] = Number(part.value);
  }
  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour,
    minute: values.minute,
    second: values.second,
  };
}

/** Abstand der Zeitzone zu UTC in Millisekunden zum Zeitpunkt `epochMs`. */
function offsetAt(epochMs: number, timeZone: string): number {
  const wall = wallClock(epochMs, timeZone);
  const wholeSeconds = epochMs - (((epochMs % 1000) + 1000) % 1000);
  return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second) - wholeSeconds;
}

/**
 * Zeitpunkt einer Wanduhrzeit in `timeZone`. Fällt die Uhrzeit in die Lücke der Umstellung auf Sommerzeit,
 * gilt die Uhrzeit danach (02:30 → 03:30); doppelte Uhrzeiten im Herbst gelten in Winterzeit.
 */
export function zonedToEpoch(wall: WallClock, timeZone: string): number {
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  const first = offsetAt(asUtc, timeZone);
  const second = offsetAt(asUtc - first, timeZone);
  return asUtc - (first === second ? first : second);
}

/** Beginn eines Tages (00:00 Uhr) in `timeZone` als Zeitpunkt. */
export function startOfDay(day: Day, timeZone: string): number {
  const [year, month, date] = dayParts(day);
  return zonedToEpoch({ year, month, day: date, hour: 0, minute: 0, second: 0 }, timeZone);
}

/** Der Tag, der zum Zeitpunkt `epochMs` in `timeZone` gilt. */
export function dayAt(epochMs: number, timeZone: string): Day {
  const wall = wallClock(epochMs, timeZone);
  return makeDay(wall.year, wall.month, wall.day);
}
