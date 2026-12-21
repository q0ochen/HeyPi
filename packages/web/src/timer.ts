import {
  addDays,
  answers,
  dayParts,
  isDay,
  isTimeZone,
  makeDay,
  MAX_COUNTDOWN_MS,
  wallClock,
  zonedToEpoch,
  type CountdownSetting,
} from "@heypi/core";

/** Die Felder unter „Timer“ in der Fußzeile, so wie sie im Formular stehen. */
export interface TimerFields {
  /** „JJJJ-MM-TT“ (Datumsfeld). */
  readonly date: string;
  /** „HH:MM“ (Uhrzeitfeld). */
  readonly time: string;
  readonly title: string;
}

/** Ohne gespeicherten Countdown schlägt das Formular zwei Wochen ab heute vor, wie beim ersten Countdown. */
const DEFAULT_DAYS = 14;
const DEFAULT_TIME = "12:00";

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** Zeitzone dieses Geräts: Datum und Uhrzeit im Formular meinen die Uhr an der Wand hier. */
export function deviceZone(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return typeof zone === "string" && isTimeZone(zone) ? zone : "Europe/Berlin";
}

/** Was im Formular steht, wenn es aufgeht: der gespeicherte Countdown oder der Vorschlag. */
export function timerFields(setting: CountdownSetting | null, nowMs: number, zone: string): TimerFields {
  if (setting !== null) {
    const end = wallClock(Date.parse(setting.ende), zone);
    return { date: makeDay(end.year, end.month, end.day), time: `${pad(end.hour)}:${pad(end.minute)}`, title: setting.titel ?? "" };
  }
  const today = wallClock(nowMs, zone);
  return { date: addDays(makeDay(today.year, today.month, today.day), DEFAULT_DAYS), time: DEFAULT_TIME, title: "" };
}

/** Prüft das Formular: das Ende als Zeitpunkt oder ein Satz, was nicht stimmt (dieselben Sätze wie vom Pi). */
export function readTimerFields(fields: TimerFields, nowMs: number, zone: string): { readonly end: number } | { readonly error: string } {
  const time = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(fields.time);
  if (!isDay(fields.date) || time === null || Number(time[1]) > 23 || Number(time[2]) > 59) {
    return { error: "Bitte Datum und Uhrzeit angeben." };
  }
  const [year, month, day] = dayParts(fields.date);
  const end = zonedToEpoch({ year, month, day, hour: Number(time[1]), minute: Number(time[2]), second: 0 }, zone);
  if (end <= nowMs) return { error: answers.countdownInPast };
  if (end - nowMs > MAX_COUNTDOWN_MS) return { error: answers.countdownTooFar };
  return { end };
}
