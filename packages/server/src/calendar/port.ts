import type { CalendarResponse, Day } from "@heypi/core";

export interface CalendarRequestOptions {
  /** Jetzt neu laden statt den gemerkten Stand nehmen („Aktualisieren“ am Monitor). */
  readonly fresh?: boolean;
}

/** Woher die Termine für den Monitor kommen. */
export interface CalendarPort {
  /** Termine, die die Tage von `from` bis ausschließlich `until` berühren (Tage in der Zeitzone des Kalenders). */
  events(from: Day, until: Day, options?: CalendarRequestOptions): Promise<CalendarResponse>;
}

/**
 * Farben der Kalender in der eingetragenen Reihenfolge (zwölf, Florian hat zehn Kalender). Weiße Schrift hat auf
 * jeder mindestens 4,5:1 Kontrast; benachbarte Farbtöne liegen weit auseinander, die ersten am weitesten.
 */
export const CALENDAR_COLORS = [
  "#3b5bdb", // Blau
  "#0b7285", // Petrol
  "#b35309", // Bernstein
  "#a61e4d", // Himbeere
  "#2f7d32", // Grün
  "#6741d9", // Violett
  "#c92a2a", // Rot
  "#5f6b07", // Oliv
  "#9c36b5", // Lila
  "#495057", // Schiefer
  "#7d4e24", // Braun
  "#087f5b", // Meergrün
] as const;

export const NO_CALENDAR_HINT = "Kein Kalender eingetragen: sudo heypi kalender";

/** Ohne eingetragenen Kalender: leere Woche mit Hinweis. */
export class NoCalendar implements CalendarPort {
  constructor(private readonly zone: string) {}

  async events(): Promise<CalendarResponse> {
    return { erreichbar: false, stand: null, zeitzone: this.zone, kalender: [], termine: [], fehler: NO_CALENDAR_HINT };
  }
}
