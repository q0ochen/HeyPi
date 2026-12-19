// Konsole am Fernseher: was die Tasten der Fernbedienung bewirken. Nur Rechnen, ohne Seite und ohne Uhr.
import { addDays, dayAt, mondayOf, type CalendarInfo, type Day } from "@heypi/core";
import { calendarKeys } from "../monitor/legend";

export type ConsoleView = "woche" | "liste";

export interface ConsoleState {
  readonly view: ConsoleView;
  /** Wochen ab der laufenden (0: diese Woche, −1: letzte). */
  readonly week: number;
  /** Erste sichtbare Zeile; null: oben bzw. in der laufenden Woche ab heute. */
  readonly offset: number | null;
}

/** Tasten der Fernbedienung; OK wird erst beim Loslassen kurz oder lang (siehe OkPress). */
export type ConsoleKey = "left" | "right" | "up" | "down" | "ok" | "back";

/** Zeichen je Zeile: die Woche in sieben Spalten zu 15 Zeichen, die Liste mit großer Schrift. */
export const COLUMNS: Readonly<Record<ConsoleView, number>> = { woche: 113, liste: 56 };
/** So viele Zeilen je Druck auf ↑ oder ↓. */
export const SCROLL_STEP = 3;
/** Ab so langem Drücken gilt OK als lang. */
export const LONG_PRESS_MS = 600;
/** Woche oder Liste merkt sich der Browser des Fernsehers. */
export const VIEW_STORAGE_KEY = "heypi.konsole.ansicht";

// Zurück: die App am Fernseher schickt „GoBack“; am Rechner tun es Esc und die Rücktaste.
const BACK_KEYS = new Set(["GoBack", "BrowserBack", "Escape", "Backspace"]);

export function keyOf(key: string): ConsoleKey | null {
  switch (key) {
    case "ArrowLeft":
      return "left";
    case "ArrowRight":
      return "right";
    case "ArrowUp":
      return "up";
    case "ArrowDown":
      return "down";
    case "Enter":
      return "ok";
    default:
      return BACK_KEYS.has(key) ? "back" : null;
  }
}

export function parseView(stored: string | null | undefined): ConsoleView {
  return stored === "liste" ? "liste" : "woche";
}

/**
 * Was eine Taste an der Ansicht ändert. `shown`: die erste Zeile, die gerade zu sehen ist – von dort aus scrollen ↑ und ↓
 * (am Ende bleibt der Zeichner stehen). Zurück wechselt zwischen Woche und Liste und springt dabei zu heute.
 */
export function press(state: ConsoleState, key: Exclude<ConsoleKey, "ok">, shown: number): ConsoleState {
  switch (key) {
    case "left":
      return { ...state, week: state.week - 1, offset: null };
    case "right":
      return { ...state, week: state.week + 1, offset: null };
    case "up":
      return { ...state, offset: Math.max(0, shown - SCROLL_STEP) };
    case "down":
      return { ...state, offset: shown + SCROLL_STEP };
    case "back":
      return { view: state.view === "woche" ? "liste" : "woche", week: 0, offset: null };
  }
}

/** Nach einer Weile ohne Taste: zurück zu heute, Woche oder Liste bleibt. */
export function rest(state: ConsoleState): ConsoleState {
  return state.week === 0 && state.offset === null ? state : { ...state, week: 0, offset: null };
}

/** Montag der gezeigten Woche und der Bereich, den die Konsole abfragt: zwei Wochen, damit die Liste weiterläuft. */
export function weekRange(nowMs: number, zone: string, week: number): { readonly monday: Day; readonly from: Day; readonly to: Day } {
  const monday = addDays(mondayOf(dayAt(nowMs, zone)), 7 * week);
  return { monday, from: monday, to: addDays(monday, 13) };
}

function nameKey(name: string): string {
  return name.normalize("NFC").trim().toLocaleLowerCase("de");
}

/** Die Schlüssel (wie in legend.ts) der Kalender, die langes OK schaltet; Namen ohne Rücksicht auf Groß- und Kleinschreibung. */
export function toggleTargets(calendars: readonly CalendarInfo[], names: readonly string[]): string[] {
  const wanted = new Set(names.map(nameKey));
  const keys = calendarKeys(calendars);
  return keys.filter((_key, index) => wanted.has(nameKey(calendars[index].name)));
}

/** Langes OK: Ist einer der Kalender ausgeblendet, kommen alle wieder; sonst verschwinden alle. */
export function toggleHidden(hidden: ReadonlySet<string>, targets: readonly string[]): { readonly hidden: Set<string>; readonly away: boolean } {
  const next = new Set(hidden);
  const away = !targets.some((key) => next.has(key));
  for (const key of targets) {
    if (away) next.add(key);
    else next.delete(key);
  }
  return { hidden: next, away };
}

export interface Timers {
  set(callback: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const browserTimers: Timers = {
  set: (callback, ms) => setTimeout(callback, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * OK kurz oder lang. Hält man OK, schickt die Fernbedienung Enter immer wieder; lang ist es nach `ms` – auch ohne
 * Loslassen –, kurz erst beim Loslassen davor.
 */
export class OkPress {
  private held = false;
  private fired = false;
  private timer: unknown = null;

  constructor(
    private readonly onShort: () => void,
    private readonly onLong: () => void,
    private readonly ms = LONG_PRESS_MS,
    private readonly timers: Timers = browserTimers,
  ) {}

  down(): void {
    if (this.held) return;
    this.held = true;
    this.fired = false;
    this.timer = this.timers.set(() => {
      this.timer = null;
      this.fired = true;
      this.onLong();
    }, this.ms);
  }

  up(): void {
    if (!this.held) return;
    this.held = false;
    this.stop();
    if (!this.fired) this.onShort();
  }

  /** Fokus weg (z. B. die App im Hintergrund): weder kurz noch lang. */
  cancel(): void {
    this.held = false;
    this.stop();
  }

  private stop(): void {
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
  }
}
