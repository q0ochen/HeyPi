import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { FastifyBaseLogger } from "fastify";
import { buildApp } from "./app";
import { withCalendarColors } from "./calendar/colors";
import { FakeCalendar } from "./calendar/fake";
import { IcalCalendar } from "./calendar/ical";
import { createLoader } from "./calendar/load";
import { NoCalendar, type CalendarPort } from "./calendar/port";
import { ConfigError, loadConfig, type Config } from "./config";
import { FileCountdown, MemoryCountdown } from "./countdown";
import { FakeMusic } from "./music/fake";
import { MusicAssistantMusic } from "./music/musicAssistant";
import { FilePowerline } from "./powerline";
import { FileReboot } from "./reboot";
import type { MusicPort } from "./music/port";
import { VERSION } from "./version";
import { RememberedVolume } from "./volume/port";
import { SystemVolume } from "./volume/system";
import { BrightSkyWeather } from "./weather/brightsky";
import { FakeWeather } from "./weather/fake";
import type { WeatherPort } from "./weather/port";

/** systemd startet bei diesem Code nicht neu (RestartPreventExitStatus=78): Ohne richtige Einstellungen hilft kein Neustart. */
const EXIT_CONFIG = 78;

/** Im Release liegt die Web-App neben dem Server: /opt/heypi/server/heypi-server.mjs und /opt/heypi/web/. */
function bundledWebDir(): string | null {
  const dir = fileURLToPath(new URL("../web/", import.meta.url));
  return existsSync(`${dir}index.html`) ? dir : null;
}

/** Die TV-App legt `heypi update` neben den Server: /opt/heypi/releases/<Version>/tv/heypi-konsole.apk. */
function bundledTvApp(): string {
  return fileURLToPath(new URL("../tv/heypi-konsole.apk", import.meta.url));
}

function createWeather(config: Config, log: () => FastifyBaseLogger | null): WeatherPort {
  if (config.fakeWeather) return new FakeWeather(config.timeZone);
  return new BrightSkyWeather({ zone: config.timeZone, onError: (place, message) => log()?.warn({ ort: place, fehler: message }, "Wetter nicht abrufbar") });
}

function createMusic(config: Config): MusicPort {
  if (config.fakeMusic) return new FakeMusic();
  return new MusicAssistantMusic({ url: config.musicAssistantUrl, token: config.musicAssistantToken, playerName: config.playerName });
}

function createCalendar(config: Config, log: () => FastifyBaseLogger | null): CalendarPort {
  return withCalendarColors(calendarSource(config, log), config.calendarColors.colors);
}

function calendarSource(config: Config, log: () => FastifyBaseLogger | null): CalendarPort {
  if (config.fakeCalendar) return new FakeCalendar(config.timeZone);
  if (config.calendarLocations.length === 0) return new NoCalendar(config.timeZone);
  return new IcalCalendar({
    locations: config.calendarLocations,
    self: config.calendarSelf,
    zone: config.timeZone,
    refreshMinutes: config.calendarRefreshMinutes,
    load: createLoader(),
    // Nur die Nummer des Kalenders, nie seine Adresse: Die ist ein Geheimnis.
    onError: (calendar, message) => log()?.warn({ kalender: calendar, fehler: message }, "Kalender nicht abrufbar"),
  });
}

async function main(): Promise<void> {
  let config: Config;
  try {
    config = loadConfig(process.env, bundledWebDir());
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`HeyPi startet nicht: ${error.message}`);
      process.exit(EXIT_CONFIG);
    }
    throw error;
  }
  let logger: FastifyBaseLogger | null = null;
  const app = await buildApp({
    token: config.token,
    monitorToken: config.monitorToken,
    music: createMusic(config),
    volume: config.volumeSocket === null ? undefined : new RememberedVolume(new SystemVolume(config.volumeSocket)),
    calendar: createCalendar(config, () => logger),
    reboot: config.rebootFile === null ? undefined : new FileReboot(config.rebootFile),
    powerline: config.powerline === null ? undefined : new FilePowerline(config.powerline.marker, config.powerline.stateFile),
    countdown:
      config.countdownFile === null
        ? new MemoryCountdown()
        : new FileCountdown(config.countdownFile, (message) => logger?.warn({ datei: config.countdownFile }, message)),
    timeZone: config.timeZone,
    consoleHide: config.consoleHide,
    statusPage: config.statusPage,
    places: config.places,
    weather: createWeather(config, () => logger),
    tvApp: bundledTvApp(),
    webDir: config.webDir,
    logger: { level: config.logLevel },
    version: VERSION,
  });
  logger = app.log;
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      app.log.info(`${signal}: HeyPi beendet sich.`);
      void app.close().then(() => process.exit(0));
    });
  }
  await app.listen({ host: config.host, port: config.port });
  app.log.info(
    {
      version: VERSION,
      musik: config.fakeMusic ? "Attrappe" : config.musicAssistantUrl,
      lautsprecher: config.playerName,
      webApp: config.webDir ?? "aus",
      kalender: config.fakeCalendar ? "Attrappe" : config.calendarLocations.length,
      kalenderFarben: config.calendarColors.colors.size,
      monitorSchluessel: config.monitorToken !== null,
      konsoleAusblenden: config.consoleHide.length,
      statusseite: config.statusPage ?? "keine",
      wetter: config.fakeWeather ? "Attrappe" : config.places.map((place) => place.name).join(", ") || "kein Ort",
      lautstaerke: config.volumeSocket === null ? "Music Assistant" : "Pi (heypi-lautstaerke)",
      countdown: config.countdownFile ?? "nur im Speicher",
      powerline: config.powerline !== null,
    },
    "HeyPi läuft",
  );
  if (!config.fakeMusic && config.musicAssistantToken === null) app.log.warn("MA_TOKEN fehlt: Music Assistant verlangt einen Zugangsschlüssel.");
  if (config.powerlineInvalid) app.log.warn("HEYPI_POWERLINE ist keine Adresse wie 02:00:5E:10:00:01 – „Nur Powerline“ gibt es so nicht, der Neustart startet nur den Pi.");
  if (config.calendarColors.invalid.length > 0) {
    app.log.warn({ eintraege: config.calendarColors.invalid }, "HEYPI_KALENDER_FARBEN: Einträge ohne „Name=#RRGGBB“ gelten nicht.");
  }
}

main().catch((error: unknown) => {
  console.error("HeyPi ist abgestürzt:", error);
  process.exit(1);
});
