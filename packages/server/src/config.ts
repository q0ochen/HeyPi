import { resolve } from "node:path";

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
  return {
    host: text(env.HEYPI_HOST) ?? "127.0.0.1",
    port,
    token,
    musicAssistantUrl,
    musicAssistantToken: text(env.MA_TOKEN),
    playerName: text(env.MA_PLAYER) ?? "1337-Pi",
    // @fastify/static verlangt einen absoluten Pfad; relative Angaben gelten ab dem Arbeitsordner.
    webDir: webDir === null ? defaultWebDir : resolve(webDir),
    fakeMusic: ["1", "true", "ja"].includes((text(env.HEYPI_FAKE_MUSIC) ?? "").toLowerCase()),
    logLevel,
  };
}
