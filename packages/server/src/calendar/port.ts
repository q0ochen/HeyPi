import type { CalendarResponse, Day } from "@heypi/core";

/** Woher die Termine für den Monitor kommen. */
export interface CalendarPort {
  /** Termine, die die Tage von `from` bis ausschließlich `until` berühren (Tage in der Zeitzone des Kalenders). */
  events(from: Day, until: Day): Promise<CalendarResponse>;
}

/**
 * Farben der Kalender in der eingetragenen Reihenfolge. Dunkel genug für weiße Schrift
 * und hell genug, um sich vom dunklen Monitor abzuheben.
 */
export const CALENDAR_COLORS = ["#3b5bdb", "#0b7285", "#b35309", "#a61e4d", "#6741d9", "#2b8a3e"] as const;

export const NO_CALENDAR_HINT = "Kein Kalender eingetragen: sudo heypi kalender";

/** Ohne eingetragenen Kalender: leere Woche mit Hinweis. */
export class NoCalendar implements CalendarPort {
  constructor(private readonly zone: string) {}

  async events(): Promise<CalendarResponse> {
    return { erreichbar: false, stand: null, zeitzone: this.zone, kalender: [], termine: [], fehler: NO_CALENDAR_HINT };
  }
}
