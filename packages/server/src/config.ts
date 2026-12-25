import { parseCalendarColors, type CalendarColors } from "./calendar/colors";
import { resolve } from "node:path";
import { isTimeZone } from "@heypi/core";
import { isValidLocation } from "./calendar/load";
import { isAdapterAddress } from "./powerline";
import { parsePlaces, type Place } from "./weather/places";

/** Einstellungen aus der Umgebung (auf dem Pi aus /etc/heypi/heypi.env). */
export interface Config {
  readonly host: string;
  readonly port: number;
  /** Zugangsschlüssel für die Web-App und den Siri-Kurzbefehl. */
  readonly token: string;
  readonly musicAssistantUrl: string;
  readonly musicAssistantToken: string | null;
  /** Name des Lautsprechers in Music Assistant. */
  readonly playerName: string;
  /** Ordner mit der gebauten Web-App; `null`: keine Web-App ausliefern. */
  readonly webDir: string | null;
  /** Musik-Attrappe statt Music Assistant (Entwicklung, Tests). */
  readonly fakeMusic: boolean;
  readonly logLevel: string;
  /** Eigener Schlüssel für den Monitor (Kalender, Status, Befehle); lässt sich getrennt erneuern. */
  readonly monitorToken: string | null;
  /** Googles „Privatadressen im iCal-Format“ oder Dateien; geheim, nie protokollieren. */
  readonly calendarLocations: readonly string[];
  /** Eigene Adressen für „abgelehnt“, falls die Ableitung aus der Kalender-Adresse nicht reicht. */
  readonly calendarSelf: readonly string[];
  /** So lange gilt ein Abruf der Kalender. */
  readonly calendarRefreshMinutes: number;
  /** HEYPI_KALENDER_FARBEN: eigene Farben je Kalendername, wie in Google Kalender. */
  readonly calendarColors: CalendarColors;
  /** Zeitzone für Tagesgrenzen und Zeiten ohne Zone. */
  readonly timeZone: string;
  /** Kalender-Attrappe (Entwicklung, Tests). */
  readonly fakeCalendar: boolean;
  /** Steckdose des Helfers heypi-lautstaerke: Lautstärke des ganzen Pi statt des Lautsprechers in Music Assistant. */
  readonly volumeSocket: string | null;
  /** Vermerk-Datei für „Pi neu starten“ (heypi-neustart.path wacht darüber); `null`: kein Knopf. */
  readonly rebootFile: string | null;
  /**
   * „Powerline neu starten“: Vermerk (HEYPI_POWERLINE_DATEI, heypi-powerline.path wacht darüber) und die Datei, in die
   * heypi-powerline.service schreibt, wie es läuft (HEYPI_POWERLINE_STAND). Nur mit gültiger Adresse des Adapters in
   * HEYPI_POWERLINE; die steht nur auf dem Pi (das Repo ist öffentlich). `null`: kein Knopf.
   */
  readonly powerline: { readonly marker: string; readonly stateFile: string } | null;
  /** HEYPI_POWERLINE ist gesetzt, aber keine Adresse wie 02:00:5E:10:00:01: Der Knopf bleibt aus, eine Warnung steht im Journal. */
  readonly powerlineInvalid: boolean;
  /** HEYPI_KONSOLE_AUSBLENDEN: Kalender (Namen), die langes OK an der Konsole am Fernseher aus- und wieder einblendet. */
  readonly consoleHide: readonly string[];
  /** HEYPI_STATUSSEITE: Adresse der Statusseite (Ordner status/) mit Schrägstrich am Ende; `null`: keine Statuszeile. */
  readonly statusPage: string | null;
  /** HEYPI_ORTE: Orte für das Wetter in der Konsole, erkannt am Netz des Aufrufers; leer: kein Wetter. */
  readonly places: readonly Place[];
  /** Wetter-Attrappe statt Bright Sky (Entwicklung, Tests). */
  readonly fakeWeather: boolean;
  /**
   * Datei für den Countdown oben in der Web-App: HEYPI_COUNTDOWN_DATEI, sonst countdown.json im Zustandsordner, den systemd
   * dem Dienst gibt (STATE_DIRECTORY, /var/lib/heypi/zustand); `null`: nur im Speicher (Entwicklung, Tests).
   */
  readonly countdownFile: string | null;
}

export class ConfigError extends Error {
  override readonly name = "ConfigError";
}

export const MIN_TOKEN_LENGTH = 16;
const LOG_LEVELS = new Set(["fatal", "error", "warn", "info", "debug", "trace", "silent"]);

function text(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : null;
}

function flag(value: string | undefined): boolean {
  return ["1", "true", "ja"].includes((text(value) ?? "").toLowerCase());
}

function list(value: string | undefined, separator: RegExp): string[] {
  return (text(value) ?? "").split(separator).filter((item) => item.length > 0);
}

/** Höchstens so viele Kalender schaltet langes OK an der Konsole. */
const MAX_CONSOLE_HIDE = 20;

/** Kalendernamen, durch „;“ getrennt (Namen dürfen „&“, „/“ und Leerstellen enthalten); doppelte zählen einmal. */
function consoleHide(value: string | undefined): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const part of list(value, /;/)) {
    const name = part.trim();
    const key = name.normalize("NFC").toLocaleLowerCase("de");
    if (name === "" || seen.has(key)) continue;
    if (name.length > 200) throw new ConfigError(`HEYPI_KONSOLE_AUSBLENDEN: „${name.slice(0, 40)}…“ ist zu lang für einen Kalendernamen.`);
    seen.add(key);
    names.push(name);
  }
  if (names.length > MAX_CONSOLE_HIDE) throw new ConfigError(`HEYPI_KONSOLE_AUSBLENDEN: höchstens ${MAX_CONSOLE_HIDE} Kalender.`);
  return names;
}

/** Nur https, damit niemand unterwegs die Zeile fälscht; http nur auf demselben Rechner (Tests, Entwicklung). */
function statusPage(value: string | undefined): string | null {
  const address = text(value);
  if (address === null) return null;
  const url = URL.canParse(address) ? new URL(address) : null;
  const local = url?.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost");
  if (url === null || (url.protocol !== "https:" && !local) || url.search !== "" || url.hash !== "" || url.username !== "") {
    throw new ConfigError(`HEYPI_STATUSSEITE ist keine https-Adresse: ${address}`);
  }
  return url.href.endsWith("/") ? url.href : `${url.href}/`;
}

function places(value: string | undefined): Place[] {
  try {
    return parsePlaces(value);
  } catch (error) {
    throw new ConfigError(`HEYPI_ORTE: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Die Adressen sind Geheimnisse: Fehlermeldungen nennen nur ihre Nummer. */
function calendarLocations(value: string | undefined): string[] {
  const locations = list(value, /\s+/);
  locations.forEach((location, index) => {
    if (!isValidLocation(location)) {
      throw new ConfigError(`HEYPI_KALENDER_ICS: Eintrag ${index + 1} ist weder eine https-Adresse noch ein absoluter Dateipfad.`);
    }
  });
  return locations;
}

function calendarSelf(value: string | undefined): string[] {
  return list(value, /[\s,;]+/).map((address) => {
    const cleaned = address.toLowerCase().replace(/^mailto:/, "");
    if (!/^[^@\s]+@[^@\s]+$/.test(cleaned)) throw new ConfigError(`HEYPI_KALENDER_ICH: „${address}“ ist keine E-Mail-Adresse.`);
    return cleaned;
  });
}

/** systemd nennt in STATE_DIRECTORY alle Zustandsordner, durch „:“ getrennt; der erste gehört HeyPi. */
function countdownFile(explicit: string | undefined, stateDirectory: string | undefined): string | null {
  const file = text(explicit);
  if (file !== null) {
    if (!file.startsWith("/")) throw new ConfigError(`HEYPI_COUNTDOWN_DATEI ist kein absoluter Pfad: ${file}`);
    return file;
  }
  const directory = text(stateDirectory)?.split(":")[0] ?? "";
  return directory.startsWith("/") ? `${directory.replace(/\/+$/, "")}/countdown.json` : null;
}

export function loadConfig(env: Readonly<Record<string, string | undefined>>, defaultWebDir: string | null = null): Config {
  const token = text(env.HEYPI_TOKEN) ?? "";
  if (token.length < MIN_TOKEN_LENGTH) {
    throw new ConfigError(`HEYPI_TOKEN fehlt oder ist kürzer als ${MIN_TOKEN_LENGTH} Zeichen.`);
  }
  const portText = text(env.HEYPI_PORT) ?? "8930";
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new ConfigError(`HEYPI_PORT ist keine Portnummer: ${portText}`);
  const musicAssistantUrl = (text(env.MA_URL) ?? "http://127.0.0.1:8095").replace(/\/+$/, "");
  if (!URL.canParse(musicAssistantUrl) || !/^https?:$/.test(new URL(musicAssistantUrl).protocol)) {
    throw new ConfigError(`MA_URL ist keine http-Adresse: ${musicAssistantUrl}`);
  }
  const logLevel = text(env.HEYPI_LOG_LEVEL) ?? "info";
  if (!LOG_LEVELS.has(logLevel)) throw new ConfigError(`HEYPI_LOG_LEVEL kennt „${logLevel}“ nicht.`);
  const webDir = text(env.HEYPI_WEB_DIR);
  const monitorToken = text(env.HEYPI_MONITOR_TOKEN);
  if (monitorToken !== null && monitorToken.length < MIN_TOKEN_LENGTH) {
    throw new ConfigError(`HEYPI_MONITOR_TOKEN ist kürzer als ${MIN_TOKEN_LENGTH} Zeichen.`);
  }
  if (monitorToken === token) throw new ConfigError("HEYPI_MONITOR_TOKEN muss sich von HEYPI_TOKEN unterscheiden.");
  const minutesText = text(env.HEYPI_KALENDER_MINUTEN) ?? "10";
  const minutes = Number(minutesText);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
    throw new ConfigError(`HEYPI_KALENDER_MINUTEN ist keine Zahl von 1 bis 1440: ${minutesText}`);
  }
  const timeZone = text(env.HEYPI_ZEITZONE) ?? "Europe/Berlin";
  if (!isTimeZone(timeZone)) throw new ConfigError(`HEYPI_ZEITZONE kennt „${timeZone}“ nicht (Beispiel: Europe/Berlin).`);
  const volumeSocket = text(env.HEYPI_LAUTSTAERKE_SOCKET);
  if (volumeSocket !== null && !volumeSocket.startsWith("/")) {
    throw new ConfigError(`HEYPI_LAUTSTAERKE_SOCKET ist kein absoluter Pfad: ${volumeSocket}`);
  }
  const rebootFile = text(env.HEYPI_NEUSTART_DATEI);
  if (rebootFile !== null && !rebootFile.startsWith("/")) {
    throw new ConfigError(`HEYPI_NEUSTART_DATEI ist kein absoluter Pfad: ${rebootFile}`);
  }
  const powerlineMarker = text(env.HEYPI_POWERLINE_DATEI);
  const powerlineState = text(env.HEYPI_POWERLINE_STAND);
  for (const [name, value] of [
    ["HEYPI_POWERLINE_DATEI", powerlineMarker],
    ["HEYPI_POWERLINE_STAND", powerlineState],
  ] as const) {
    if (value !== null && !value.startsWith("/")) throw new ConfigError(`${name} ist kein absoluter Pfad: ${value}`);
  }
  // Ein Tippfehler in der Adresse hält HeyPi nicht auf, er nimmt nur den Knopf weg. Die Adresse selbst kommt nicht ins Journal.
  const adapter = text(env.HEYPI_POWERLINE);
  const powerlineInvalid = adapter !== null && !isAdapterAddress(adapter);
  const powerline =
    adapter !== null && !powerlineInvalid && powerlineMarker !== null && powerlineState !== null ? { marker: powerlineMarker, stateFile: powerlineState } : null;
  return {
    host: text(env.HEYPI_HOST) ?? "127.0.0.1",
    port,
    token,
    musicAssistantUrl,
    musicAssistantToken: text(env.MA_TOKEN),
    playerName: text(env.MA_PLAYER) ?? "1337-Pi",
    // @fastify/static verlangt einen absoluten Pfad; relative Angaben gelten ab dem Arbeitsordner.
    webDir: webDir === null ? defaultWebDir : resolve(webDir),
    fakeMusic: flag(env.HEYPI_FAKE_MUSIC),
    logLevel,
    monitorToken,
    calendarLocations: calendarLocations(env.HEYPI_KALENDER_ICS),
    calendarSelf: calendarSelf(env.HEYPI_KALENDER_ICH),
    calendarRefreshMinutes: minutes,
    calendarColors: parseCalendarColors(env.HEYPI_KALENDER_FARBEN),
    timeZone,
    fakeCalendar: flag(env.HEYPI_FAKE_KALENDER),
    volumeSocket,
    rebootFile,
    powerline,
    powerlineInvalid,
    consoleHide: consoleHide(env.HEYPI_KONSOLE_AUSBLENDEN),
    statusPage: statusPage(env.HEYPI_STATUSSEITE),
    places: places(env.HEYPI_ORTE),
    fakeWeather: flag(env.HEYPI_FAKE_WETTER),
    countdownFile: countdownFile(env.HEYPI_COUNTDOWN_DATEI, env.STATE_DIRECTORY),
  };
}
