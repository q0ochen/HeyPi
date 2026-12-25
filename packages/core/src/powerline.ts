/**
 * Neustart des Powerline-Adapters am Pi („Neustart“ → „Powerline neu starten“ in der Web-App).
 *
 * HeyPi legt nur einen Vermerk an. Der Dienst heypi-powerline (root, nur mit CAP_NET_RAW) schickt dem Adapter „neu starten“
 * und schreibt in eine Datei, wie es läuft und ausgeht. Hier stehen die Zustände dieser Datei und die Sätze dazu,
 * für den Server und die Web-App.
 */

/** Wie ein Neustart ausgehen kann. `nicht-gestartet` stellt der Server fest: Der Dienst hat den Vermerk nicht geholt. */
export const POWERLINE_OUTCOMES = [
  "geklappt",
  "nicht-zurueck",
  "nicht-neu-gestartet",
  "keine-antwort",
  "fehler",
  "nicht-eingerichtet",
  "abgebrochen",
  "nicht-gestartet",
] as const;
export type PowerlineOutcome = (typeof POWERLINE_OUTCOMES)[number];

/** Wo ein laufender Neustart steht: fragt nach der Version, hat „neu starten“ geschickt, wartet auf die Rückkehr, holt den Pi ans Kabel. */
export const POWERLINE_STEPS = ["fragt", "startet", "wartet", "kabel"] as const;
export type PowerlineStep = (typeof POWERLINE_STEPS)[number];

/** Über das Netzwerkkabel (eth0) oder über WLAN, Fritzbox und den zweiten Adapter (wlan0). */
export type PowerlinePath = "kabel" | "wlan";

export interface PowerlineState {
  /** `bereit`: eingerichtet, kein Lauf bekannt. `angefordert`: Der Vermerk liegt, der Dienst hat ihn noch nicht geholt. */
  readonly zustand: "bereit" | "angefordert" | "laeuft" | PowerlineOutcome;
  readonly schritt?: PowerlineStep;
  /** Wann HeyPi den Neustart angefordert hat (ISO), solange der Dienst ihn nicht geholt hat. */
  readonly angefordert?: string;
  /** Beginn und Ende des Laufs (ISO). */
  readonly beginn?: string;
  readonly ende?: string;
  /** Über welchen Weg der Pi den Adapter erreicht hat. */
  readonly weg?: PowerlinePath;
  /** Sekunden vom „neu starten“, bis der Adapter wieder antwortet. */
  readonly dauer?: number;
  /** Der Pi war im Notweg (WLAN) und wurde danach zurück ans Kabel geholt. */
  readonly notweg?: boolean;
  /** Erreicht der Pi am Ende die Fritzbox über das Kabel? */
  readonly kabel?: boolean;
  /** Der Adapter hat „neu starten“ mit dieser Kennziffer abgelehnt. */
  readonly kennziffer?: number;
}

/** So lange dauert ein Neustart gewöhnlich, für die Sätze vorher. */
export const POWERLINE_TYPICAL_SECONDS = 10;

const OUTCOMES: ReadonlySet<string> = new Set(POWERLINE_OUTCOMES);
const STEPS: ReadonlySet<string> = new Set(POWERLINE_STEPS);

export function isPowerlineOutcome(value: unknown): value is PowerlineOutcome {
  return typeof value === "string" && OUTCOMES.has(value);
}

/** Läuft gerade ein Neustart (oder ist er angefordert)? Dann gibt es keinen zweiten. */
export function isPowerlineBusy(state: PowerlineState | null | undefined): boolean {
  return state?.zustand === "angefordert" || state?.zustand === "laeuft";
}

/** Ist der Lauf zu Ende? */
export function isPowerlineFinal(state: PowerlineState | null | undefined): boolean {
  return state !== null && state !== undefined && isPowerlineOutcome(state.zustand);
}

/** Wann der Lauf begann oder angefordert wurde (Millisekunden); `NaN`, wenn unbekannt. */
export function powerlineSince(state: PowerlineState): number {
  return Date.parse(state.beginn ?? state.angefordert ?? "");
}

function isoTime(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 40) return undefined;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}

function wholeNumber(value: unknown, max: number): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > max) return undefined;
  return Math.round(value);
}

/**
 * Liest, was der Dienst geschrieben hat: nur bekannte Felder mit passenden Werten, alles andere fällt weg.
 * `null`: kein Zustand zu erkennen.
 */
export function readPowerlineState(value: unknown): PowerlineState | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const zustand = raw.zustand;
  if (zustand !== "laeuft" && !isPowerlineOutcome(zustand)) return null;
  const beginn = isoTime(raw.beginn);
  const ende = isoTime(raw.ende);
  const schritt = zustand === "laeuft" && typeof raw.schritt === "string" && STEPS.has(raw.schritt) ? (raw.schritt as PowerlineStep) : undefined;
  const weg = raw.weg === "kabel" || raw.weg === "wlan" ? raw.weg : undefined;
  const dauer = wholeNumber(raw.dauer, 3600);
  const kennziffer = wholeNumber(raw.kennziffer, 255);
  return {
    zustand,
    ...(schritt === undefined ? {} : { schritt }),
    ...(beginn === undefined ? {} : { beginn }),
    ...(ende === undefined || zustand === "laeuft" ? {} : { ende }),
    ...(weg === undefined ? {} : { weg }),
    ...(dauer === undefined ? {} : { dauer }),
    ...(typeof raw.notweg === "boolean" ? { notweg: raw.notweg } : {}),
    ...(typeof raw.kabel === "boolean" ? { kabel: raw.kabel } : {}),
    ...(kennziffer === undefined ? {} : { kennziffer }),
  };
}

function seconds(n: number): string {
  return n === 1 ? "1 Sekunde" : `${n} Sekunden`;
}

/** Wie der Neustart ausgegangen ist (oder dass er läuft), als ganzer Satz zum Anzeigen und Vorlesen. */
export function powerlineSentence(state: PowerlineState): string {
  switch (state.zustand) {
    case "bereit":
      return "Der Powerline-Adapter ist bereit für einen Neustart.";
    case "angefordert":
    case "laeuft":
      return "Der Powerline-Adapter startet neu …";
    case "geklappt": {
      const back =
        state.dauer === undefined ? "Geklappt: Der Powerline-Adapter ist wieder da." : `Geklappt: Der Powerline-Adapter war nach ${seconds(state.dauer)} wieder da.`;
      if (state.notweg === true) return `${back} ${state.kabel === false ? "Zurück am Kabel ist der Pi aber noch nicht." : "Der Pi ist zurück am Kabel."}`;
      return state.kabel === false ? `${back} Über das Kabel erreicht der Pi die Fritzbox aber noch nicht.` : back;
    }
    case "nicht-zurueck":
      return "Der Powerline-Adapter hat neu gestartet, ist aber nach zwei Minuten noch nicht wieder da.";
    case "nicht-neu-gestartet":
      return state.kennziffer === undefined
        ? "Der Powerline-Adapter hat sich nicht neu gestartet."
        : `Der Powerline-Adapter hat das Neustarten abgelehnt (Kennziffer ${state.kennziffer}).`;
    case "keine-antwort":
      return (
        "Der Powerline-Adapter antwortet nicht, darum habe ich nichts geschickt. " +
        "Meist ist die Strecke über die Stromleitung getrennt und kommt von selbst wieder, sonst hat er keinen Strom."
      );
    case "fehler":
      return "Beim Neustart des Powerline-Adapters ist etwas schiefgegangen. Näheres am Pi: sudo heypi powerline";
    case "nicht-eingerichtet":
      return "Die Adresse des Powerline-Adapters fehlt. Am Pi: sudo heypi powerline suchen";
    case "abgebrochen":
      return "Der Neustart des Powerline-Adapters wurde abgebrochen.";
    case "nicht-gestartet":
      return "Der Neustart des Powerline-Adapters ist nicht angelaufen. Am Pi: sudo heypi powerline";
  }
}

/** Kurz, für „Zuletzt …“ unter dem Knopf. */
export function powerlineBrief(state: PowerlineState): string {
  switch (state.zustand) {
    case "geklappt":
      return state.dauer === undefined ? "wieder da" : `nach ${seconds(state.dauer)} wieder da`;
    case "nicht-zurueck":
      return "nicht wieder da";
    case "nicht-neu-gestartet":
      return "nicht neu gestartet";
    case "keine-antwort":
      return "Adapter antwortete nicht";
    case "angefordert":
    case "laeuft":
      return "startet gerade neu";
    case "bereit":
      return "noch nie";
    default:
      return "nicht geklappt";
  }
}
