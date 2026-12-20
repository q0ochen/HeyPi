import type { FetchLike } from "./api";

/**
 * Die Statuszeile: wie es dem Pi geht, in Grün, Orange oder Rot.
 * Sie kommt nicht vom Pi, sondern von seiner Statusseite (Ordner status/): Der Pi meldet sich dort alle 2 Minuten, und bleibt er
 * still, wird sie rot. So zeigt HeyPi auch dann etwas, wenn der Pi weg ist.
 */
export type PiLevel = "gruen" | "orange" | "rot";

/** Antwort der Statusseite (`?json`). */
export interface PiReport {
  readonly level: PiLevel;
  readonly text: string;
}

export interface PiLine {
  /** Farbe; `unbekannt` ist blass (noch keine Antwort, oder dieses Gerät ist offline). */
  readonly level: PiLevel | "unbekannt";
  readonly text: string;
}

const LEVELS: readonly string[] = ["gruen", "orange", "rot"] satisfies PiLevel[];
const MAX_TEXT_LENGTH = 200;
const TIMEOUT_MS = 10_000;

/** Holt die Zeile von der Statusseite (Adresse mit Schrägstrich am Ende); `null`, wenn sie nicht oder nicht brauchbar antwortet. */
export async function loadPiReport(page: string, fetchImpl: FetchLike = (url, init) => fetch(url, init)): Promise<PiReport | null> {
  try {
    const response = await fetchImpl(`${page}?json`, { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(TIMEOUT_MS) });
    const body = (await response.json()) as { stufe?: unknown; text?: unknown } | null;
    if (!response.ok || typeof body?.text !== "string" || typeof body.stufe !== "string" || !LEVELS.includes(body.stufe)) return null;
    return { level: body.stufe as PiLevel, text: body.text.slice(0, MAX_TEXT_LENGTH) };
  } catch {
    return null;
  }
}

/**
 * Link zur Statusseite. Mit dem Schlüssel aus `insightKey` zeigt sie auch die Werte hinter der Zeile; er steht im #-Teil, den
 * der Browser nicht an den Webhoster schickt. Ohne ihn (`null`) sieht man dort nur die Zeile.
 */
export function statusPageLink(page: string, insights: string | null): string {
  return insights === null ? page : `${page}#einblicke=${insights}`;
}

/**
 * Die Zeile aus zwei Quellen: was die Statusseite sagt (`undefined`: noch keine Antwort, `null`: antwortet nicht)
 * und ob dieses Gerät den Pi gerade selbst erreicht (`null`: noch nicht versucht).
 */
export function describePi(report: PiReport | null | undefined, reachable: boolean | null): PiLine {
  if (report === undefined) return { level: "unbekannt", text: "…" };
  // Antwortet HeyPi selbst, ist der Pi da: Dann fehlt nur die Verbindung zwischen Pi und Statusseite.
  if (reachable === true && report === null) return { level: "orange", text: "Läuft, Statusseite antwortet nicht" };
  if (reachable === true && report?.level === "rot") return { level: "orange", text: "Läuft, aber die Statusmeldung fehlt" };
  if (report === null) return { level: "unbekannt", text: "Status unbekannt" };
  return report;
}
