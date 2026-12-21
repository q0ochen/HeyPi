import { makeDay, MONTHS_DE, weekday, WEEKDAYS_SHORT_DE, daysBetween } from "./calendar/dates";
import { wallClock } from "./calendar/zone";

/** Der Countdown oben in HeyPi, wie ihn der Pi speichert und `/api/status` meldet. */
export interface CountdownSetting {
  /** Ende als Zeitpunkt (ISO 8601 in UTC). */
  readonly ende: string;
  /** Eigener Name, etwa „Ferien“; `null`: keiner. */
  readonly titel: string | null;
  /** Oben eingeblendet; ausgeblendet bleibt er gespeichert und lässt sich wieder einblenden. */
  readonly an: boolean;
}

/** So lang darf der Name sein; er steht in einer Zeile über den Zahlen. */
export const MAX_COUNTDOWN_TITLE = 40;
/** Weiter als zehn Jahre voraus ist sicher ein Tippfehler. */
export const MAX_COUNTDOWN_MS = 10 * 366 * 86_400_000;

const SECONDS_PER_DAY = 86_400;
const SECONDS_PER_HOUR = 3_600;
/** Ohne Jahr, solange das Ende in den nächsten elf Monaten liegt: „Mo 4. Januar“ ist dann eindeutig. */
const WITHOUT_YEAR_MS = 330 * 86_400_000;

const WEEKDAYS_LONG_DE = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"] as const;
/** Steuer- und Formatzeichen (etwa Richtungszeichen); Zeilentrenner fängt danach `\s` ab. */
const CONTROL = /[\p{Cc}\p{Cf}]/gu;

/** Was bis zum Ende übrig ist. Gezählt wird wie bei einer Stoppuhr: Am Anfang von zwei Wochen stehen 14 Tage und 336 Stunden. */
export interface CountdownLeft {
  readonly days: number;
  readonly hours: number;
  readonly minutes: number;
  readonly seconds: number;
  /** Alle Stunden zusammen, ohne Tage: 13 Tage und 23 Stunden sind 335. */
  readonly totalHours: number;
  /** Das Ende ist erreicht. */
  readonly over: boolean;
}

export function countdownLeft(endMs: number, nowMs: number): CountdownLeft {
  const total = Math.max(0, Math.ceil((endMs - nowMs) / 1000));
  return {
    days: Math.floor(total / SECONDS_PER_DAY),
    hours: Math.floor((total % SECONDS_PER_DAY) / SECONDS_PER_HOUR),
    minutes: Math.floor((total % SECONDS_PER_HOUR) / 60),
    seconds: total % 60,
    totalHours: Math.floor(total / SECONDS_PER_HOUR),
    over: total === 0,
  };
}

function unit(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Zeile 1 des Countdowns: „13 Tage · 23 Std · 59 Min · 12 Sek“. */
export function countdownLine(left: CountdownLeft): string {
  return `${unit(left.days, "Tag", "Tage")} · ${left.hours} Std · ${left.minutes} Min · ${left.seconds} Sek`;
}

/** „Stunde“ oder „Stunden“ hinter der großen Zahl. */
export function hoursWord(count: number): string {
  return count === 1 ? "Stunde" : "Stunden";
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** „Mo 4. Januar, 12:00“; liegt das Ende weiter weg als elf Monate, mit Jahr. */
export function endLabel(endMs: number, nowMs: number, timeZone: string): string {
  const wall = wallClock(endMs, timeZone);
  const day = makeDay(wall.year, wall.month, wall.day);
  const year = Math.abs(endMs - nowMs) < WITHOUT_YEAR_MS ? "" : ` ${wall.year}`;
  return `${WEEKDAYS_SHORT_DE[weekday(day)]} ${wall.day}. ${MONTHS_DE[wall.month - 1]}${year}, ${pad(wall.hour)}:${pad(wall.minute)}`;
}

/** Die kleine Zeile über den Zahlen: „Countdown bis Mo 4. Januar, 12:00“ oder „Ferien · bis Mo 4. Januar, 12:00“. */
export function countdownCaption(title: string | null, endMs: number, nowMs: number, timeZone: string): string {
  const until = `bis ${endLabel(endMs, nowMs, timeZone)}`;
  return title === null ? `Countdown ${until}` : `${title} · ${until}`;
}

/** Zum Vorlesen: „heute, 12:00 Uhr“, „morgen, 12:00 Uhr“, „Montag, 4. Januar, 12:00 Uhr“. */
export function spokenEnd(endMs: number, nowMs: number, timeZone: string): string {
  const wall = wallClock(endMs, timeZone);
  const now = wallClock(nowMs, timeZone);
  const day = makeDay(wall.year, wall.month, wall.day);
  const distance = daysBetween(makeDay(now.year, now.month, now.day), day);
  const time = `${pad(wall.hour)}:${pad(wall.minute)} Uhr`;
  if (distance === 0) return `heute, ${time}`;
  if (distance === 1) return `morgen, ${time}`;
  if (distance === -1) return `gestern, ${time}`;
  const year = Math.abs(endMs - nowMs) < WITHOUT_YEAR_MS ? "" : ` ${wall.year}`;
  return `${WEEKDAYS_LONG_DE[weekday(day)]}, ${wall.day}. ${MONTHS_DE[wall.month - 1]}${year}, ${time}`;
}

/** „A“, „A und B“, „A, B und C“. */
function joinAnd(parts: readonly string[]): string {
  return parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} und ${parts[parts.length - 1]}`;
}

/**
 * Was übrig ist, als Satzteil zum Vorlesen: „335 Stunden, also 13 Tage, 23 Stunden und 59 Minuten“, unter einem Tag
 * „5 Stunden und 12 Minuten“, dann „12 Minuten“ und zuletzt „30 Sekunden“.
 */
export function spokenLeft(left: CountdownLeft): string {
  const hours = left.hours > 0 ? unit(left.hours, "Stunde", "Stunden") : null;
  const minutes = left.minutes > 0 ? unit(left.minutes, "Minute", "Minuten") : null;
  if (left.totalHours >= 24) {
    const parts = [unit(left.days, "Tag", "Tage"), hours, minutes].filter((part): part is string => part !== null);
    return `${unit(left.totalHours, "Stunde", "Stunden")}, also ${joinAnd(parts)}`;
  }
  if (left.totalHours >= 1) return joinAnd([unit(left.totalHours, "Stunde", "Stunden"), ...(minutes === null ? [] : [minutes])]);
  if (left.minutes >= 1) return unit(left.minutes, "Minute", "Minuten");
  return unit(left.seconds, "Sekunde", "Sekunden");
}

/** Ein Name für den Countdown: ohne Steuerzeichen, Leerraum zusammengefasst, höchstens 40 Zeichen; leer heißt kein Name. */
export function cleanCountdownTitle(value: string): string | null {
  const title = Array.from(value.replace(CONTROL, " ").replace(/\s+/g, " ").trim()).slice(0, MAX_COUNTDOWN_TITLE).join("").trim();
  return title.length > 0 ? title : null;
}

/** Liest einen gespeicherten oder geschickten Countdown; alles Unbrauchbare ergibt `null`. */
export function readCountdown(value: unknown): CountdownSetting | null {
  if (typeof value !== "object" || value === null) return null;
  const { ende, titel, an } = value as Record<string, unknown>;
  if (typeof ende !== "string" || typeof an !== "boolean" || (titel !== null && typeof titel !== "string")) return null;
  const end = Date.parse(ende);
  if (!Number.isFinite(end)) return null;
  return { ende: new Date(end).toISOString(), titel: titel === null ? null : cleanCountdownTitle(titel), an };
}
