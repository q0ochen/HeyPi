import { answers, isPowerlineBusy, isPowerlineFinal, powerlineBrief, powerlineSentence, powerlineSince, type PowerlineState } from "@heypi/core";

/** Was sich unten unter „Neustart“ neu starten lässt (aus dem Status) und wie der letzte Powerline-Neustart steht. */
export interface Restarts {
  readonly pi: boolean;
  /** `null`: kein Powerline-Neustart eingerichtet. */
  readonly powerline: PowerlineState | null;
}

/** Ältere Fassungen von HeyPi nennen nichts davon; sie kennen nur „Pi neu starten“. */
export const OLD_RESTARTS: Restarts = { pi: true, powerline: null };

/** Ein Powerline-Neustart, den diese Seite angestoßen hat. */
export interface PendingPowerline {
  /** Angefordert nach der Uhr des Pi (Millisekunden): Ein Lauf, der danach beginnt, ist dieser. */
  readonly since: number;
  /** Bis dahin wartet die Seite auf den Ausgang (Uhr dieses Geräts). */
  readonly until: number;
  /** Der Eintrag unter den Antworten, der den Ausgang bekommt. */
  readonly entry: number;
}

/** So lange wartet die Seite auf den Ausgang (der Dienst hört nach spätestens gut vier Minuten auf). */
export const POWERLINE_WAIT_MS = 6 * 60_000;
/** Kleiner Spielraum, falls die Uhr des Pi dazwischen gestellt wurde; ein älterer Lauf liegt immer weiter zurück. */
const CLOCK_SLACK_MS = 2_000;

/** Steht oben statt des Liedes, solange der Adapter neu startet – auch statt „HeyPi ist nicht erreichbar“. */
export const POWERLINE_LINE = "Powerline startet neu …";

export type PowerlineProgress =
  | { readonly kind: "idle" }
  | { readonly kind: "running" }
  | { readonly kind: "done"; readonly text: string; readonly ok: boolean };

/**
 * Was die Seite zeigen soll. `state`: was der Pi gerade meldet; `undefined`, wenn er nicht antwortet (dann ist es
 * während eines eigenen Neustarts gerade das Erwartete). Ohne eigenen Neustart zeigt die Seite nur, dass einer läuft.
 */
export function powerlineProgress(pending: PendingPowerline | null, state: PowerlineState | null | undefined, now: number): PowerlineProgress {
  if (pending === null) return isPowerlineBusy(state) ? { kind: "running" } : { kind: "idle" };
  if (state !== null && state !== undefined && isPowerlineFinal(state) && powerlineSince(state) >= pending.since - CLOCK_SLACK_MS) {
    return { kind: "done", text: powerlineSentence(state), ok: state.zustand === "geklappt" };
  }
  if (now > pending.until) return { kind: "done", text: answers.powerlineNoNews, ok: false };
  return { kind: "running" };
}

/** Kalendertag in der Zeitzone, als Zahl zum Vergleichen, und die Teile für die Anzeige. */
function localParts(time: number, zone: string) {
  const parts = new Intl.DateTimeFormat("de-DE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(time);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  const day = Date.UTC(Number(get("year")), Number(get("month")) - 1, Number(get("day"))) / 86_400_000;
  return { day, year: get("year"), date: `${get("day")}.${get("month")}.`, clock: `${get("hour")}:${get("minute")}` };
}

/** „heute, 00:31 Uhr“, „gestern, 23:38 Uhr“, „24.12., 23:38 Uhr“ (mit Jahr, wenn es nicht dieses ist). */
export function whenLabel(time: number, now: number, zone: string): string {
  const then = localParts(time, zone);
  const today = localParts(now, zone);
  const date = today.day - then.day === 0 ? "heute" : today.day - then.day === 1 ? "gestern" : then.year === today.year ? then.date : `${then.date}${then.year}`;
  return `${date}, ${then.clock} Uhr`;
}

/** Die Zeile unter „Powerline neu starten“: wie der letzte Lauf ausging; `null`, wenn keiner bekannt ist. */
export function lastPowerlineLine(state: PowerlineState | null, now: number, zone: string): string | null {
  if (state === null || isPowerlineBusy(state)) return null;
  if (!isPowerlineFinal(state)) return null;
  const since = powerlineSince(state);
  return Number.isFinite(since) ? `Zuletzt ${whenLabel(since, now, zone)}: ${powerlineBrief(state)}` : `Zuletzt: ${powerlineBrief(state)}`;
}
