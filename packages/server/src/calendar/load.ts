import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";

/**
 * Holt eine Kalenderdatei: https-Adresse (Googles „Privatadresse im iCal-Format“) oder Datei auf dem Pi.
 * Die Adresse ist ein Geheimnis – sie steht in keiner Fehlermeldung und in keinem Protokoll.
 */
export type CalendarLoader = (location: string) => Promise<string>;

export interface LoadLimits {
  /** Höchstdauer eines Abrufs. */
  readonly timeoutMs: number;
  /** Größte erlaubte Datei; Googles Kalender enthält alle Termine seit Jahren. */
  readonly maxBytes: number;
}

export const DEFAULT_LOAD_LIMITS: LoadLimits = { timeoutMs: 20_000, maxBytes: 30 * 1024 * 1024 };

/** Fehler beim Holen, mit einer Beschreibung ohne die Adresse. */
export class CalendarLoadError extends Error {
  override readonly name = "CalendarLoadError";
}

export function isRemoteLocation(location: string): boolean {
  return /^(https?|webcal):\/\//i.test(location);
}

/** Erlaubt: https://…, http://…, webcal://…, file://… und absolute Pfade. */
export function isValidLocation(location: string): boolean {
  if (isRemoteLocation(location)) return URL.canParse(location.replace(/^webcal:/i, "https:"));
  if (/^file:\/\//i.test(location)) return URL.canParse(location);
  return location.startsWith("/");
}

async function readLimited(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new CalendarLoadError("Kalender ist zu groß");
  if (response.body === null) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new CalendarLoadError("Kalender ist zu groß");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function loadRemote(location: string, limits: LoadLimits): Promise<string> {
  const url = location.replace(/^webcal:/i, "https:");
  let response: Response;
  try {
    response = await fetch(url, {
      signal: AbortSignal.timeout(limits.timeoutMs),
      headers: { Accept: "text/calendar, */*;q=0.5", "User-Agent": "HeyPi-Monitor" },
      redirect: "follow",
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    throw new CalendarLoadError(timedOut ? "Kalender antwortet nicht rechtzeitig" : "Kalender nicht erreichbar");
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new CalendarLoadError(
      response.status === 404 || response.status === 401 || response.status === 403
        ? `Kalender-Adresse gilt nicht mehr (HTTP ${response.status})`
        : `Kalender meldet HTTP ${response.status}`,
    );
  }
  try {
    return await readLimited(response, limits.maxBytes);
  } catch (error) {
    if (error instanceof CalendarLoadError) throw error;
    throw new CalendarLoadError("Kalender brach beim Laden ab");
  }
}

async function loadFile(location: string, limits: LoadLimits): Promise<string> {
  const path = /^file:\/\//i.test(location) ? fileURLToPath(location) : location;
  try {
    const info = await stat(path);
    if (info.size > limits.maxBytes) throw new CalendarLoadError("Kalenderdatei ist zu groß");
    return await readFile(path, "utf8");
  } catch (error) {
    if (error instanceof CalendarLoadError) throw error;
    throw new CalendarLoadError("Kalenderdatei nicht lesbar");
  }
}

export function createLoader(limits: LoadLimits = DEFAULT_LOAD_LIMITS): CalendarLoader {
  return (location) => (isRemoteLocation(location) ? loadRemote(location, limits) : loadFile(location, limits));
}
