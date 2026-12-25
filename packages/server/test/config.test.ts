import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config";

const TOKEN = "0123456789abcdef";

describe("Einstellungen", () => {
  it("hat brauchbare Vorgaben", () => {
    expect(loadConfig({ HEYPI_TOKEN: TOKEN }, "/opt/heypi/web/")).toEqual({
      host: "127.0.0.1",
      port: 8930,
      token: TOKEN,
      musicAssistantUrl: "http://127.0.0.1:8095",
      musicAssistantToken: null,
      playerName: "1337-Pi",
      webDir: "/opt/heypi/web/",
      fakeMusic: false,
      logLevel: "info",
      monitorToken: null,
      calendarLocations: [],
      calendarSelf: [],
      consoleHide: [],
      calendarRefreshMinutes: 10,
      calendarColors: { colors: new Map(), invalid: [] },
      timeZone: "Europe/Berlin",
      fakeCalendar: false,
      volumeSocket: null,
      rebootFile: null,
      powerline: null,
      powerlineInvalid: false,
      statusPage: null,
      places: [],
      fakeWeather: false,
      countdownFile: null,
    });
  });

  it("liest die Orte für das Wetter und nennt Fehler mit HEYPI_ORTE", () => {
    const config = loadConfig({ HEYPI_TOKEN: TOKEN, HEYPI_ORTE: "Sonneberg 192.168.137.0/24 50.35 11.17; Bamberg 192.168.178.0/24 49,89 10,89", HEYPI_FAKE_WETTER: "1" });
    expect(config.places.map((place) => [place.name, place.lat, place.lon])).toEqual([
      ["Sonneberg", 50.35, 11.17],
      ["Bamberg", 49.89, 10.89],
    ]);
    expect(config.fakeWeather).toBe(true);
    expect(() => loadConfig({ HEYPI_TOKEN: TOKEN, HEYPI_ORTE: "Bamberg 192.168.178.0/33 49.89 10.89" })).toThrow(/^HEYPI_ORTE: Bamberg: „192.168.178.0\/33“ ist kein Netz/);
  });

  it("nimmt als Statusseite nur eine https-Adresse (http nur auf demselben Rechner)", () => {
    const page = (value: string) => loadConfig({ HEYPI_TOKEN: TOKEN, HEYPI_STATUSSEITE: value }).statusPage;
    expect(page(" https://status.pi.e-ip.eu ")).toBe("https://status.pi.e-ip.eu/");
    expect(page("https://example.org/pi/status/")).toBe("https://example.org/pi/status/");
    expect(page("http://127.0.0.1:8934/")).toBe("http://127.0.0.1:8934/");
    expect(page("")).toBeNull();
    for (const bad of ["http://status.pi.e-ip.eu/", "status.pi.e-ip.eu", "javascript:alert(1)", "https://status.pi.e-ip.eu/?json", "https://a:b@example.org/"]) {
      expect(() => page(bad), bad).toThrow("HEYPI_STATUSSEITE");
    }
  });

  it("nimmt die Lautstärke des Pi über den Helfer", () => {
    expect(loadConfig({ HEYPI_TOKEN: TOKEN, HEYPI_LAUTSTAERKE_SOCKET: "/run/heypi-lautstaerke/socket" }).volumeSocket).toBe(
      "/run/heypi-lautstaerke/socket",
    );
    expect(() => loadConfig({ HEYPI_TOKEN: TOKEN, HEYPI_LAUTSTAERKE_SOCKET: "socket" })).toThrow("HEYPI_LAUTSTAERKE_SOCKET");
  });

  it("nimmt den Vermerk für „Pi neu starten“ nur als absoluten Pfad", () => {
    expect(loadConfig({ HEYPI_TOKEN: TOKEN, HEYPI_NEUSTART_DATEI: "/run/heypi/neustart" }).rebootFile).toBe("/run/heypi/neustart");
    expect(() => loadConfig({ HEYPI_TOKEN: TOKEN, HEYPI_NEUSTART_DATEI: "neustart" })).toThrow("HEYPI_NEUSTART_DATEI");
  });

  describe("„Powerline neu starten“", () => {
    // Erfundene Adresse: Die echte steht nur auf dem Pi, das Repo ist öffentlich.
    const ADAPTER = "02:00:5e:10:00:01";
    const FILES = { HEYPI_POWERLINE_DATEI: "/run/heypi/powerline", HEYPI_POWERLINE_STAND: "/var/lib/heypi-powerline/stand.json" };
    const powerline = (env: Record<string, string>) => loadConfig({ HEYPI_TOKEN: TOKEN, ...env });

    it("gibt es mit Adresse, Vermerk und Zustandsdatei", () => {
      expect(powerline({ HEYPI_POWERLINE: ` ${ADAPTER} `, ...FILES })).toMatchObject({
        powerline: { marker: "/run/heypi/powerline", stateFile: "/var/lib/heypi-powerline/stand.json" },
        powerlineInvalid: false,
      });
    });

    it("gibt es nicht ohne Adresse oder ohne die Dateien vom Dienst", () => {
      expect(powerline(FILES).powerline).toBeNull();
      expect(powerline({ HEYPI_POWERLINE: "", ...FILES }).powerline).toBeNull();
      expect(powerline({ HEYPI_POWERLINE: ADAPTER, HEYPI_POWERLINE_DATEI: FILES.HEYPI_POWERLINE_DATEI }).powerline).toBeNull();
      expect(powerline({ HEYPI_POWERLINE: ADAPTER, HEYPI_POWERLINE_STAND: FILES.HEYPI_POWERLINE_STAND }).powerline).toBeNull();
      expect(powerline({ HEYPI_POWERLINE: ADAPTER }).powerlineInvalid).toBe(false);
    });

    it("nimmt eine falsche Adresse nicht, startet aber trotzdem", () => {
      for (const bad of ["02:00:5e:10:00", "02-00-5e-10-00-01", "01:00:5e:10:00:01", "ff:ff:ff:ff:ff:ff", "00:00:00:00:00:00", "00:b0:52:00:00:01", "adapter"]) {
        expect(powerline({ HEYPI_POWERLINE: bad, ...FILES }), bad).toMatchObject({ powerline: null, powerlineInvalid: true });
      }
    });

    it("nimmt die Dateien nur als absolute Pfade", () => {
      expect(() => powerline({ HEYPI_POWERLINE: ADAPTER, ...FILES, HEYPI_POWERLINE_DATEI: "powerline" })).toThrow("HEYPI_POWERLINE_DATEI");
      expect(() => powerline({ HEYPI_POWERLINE: ADAPTER, ...FILES, HEYPI_POWERLINE_STAND: "stand.json" })).toThrow("HEYPI_POWERLINE_STAND");
    });
  });

  it("liest Kalender und Monitor-Schlüssel", () => {
    const google = "https://calendar.google.com/calendar/ical/florian%40example.org/private-abc/basic.ics";
    const config = loadConfig({
      HEYPI_TOKEN: TOKEN,
      HEYPI_MONITOR_TOKEN: "monitor-0123456789",
      HEYPI_KALENDER_ICS: ` ${google}\n /var/lib/heypi/ferien.ics `,
      HEYPI_KALENDER_ICH: "mailto:Florian@Example.org, zweite@example.org",
      HEYPI_KALENDER_MINUTEN: "15",
      HEYPI_ZEITZONE: "Europe/Vienna",
      HEYPI_FAKE_KALENDER: "ja",
      HEYPI_KALENDER_FARBEN: "Termine=#9FC6E7; Holzmarkt / Bamberg=c2c2c2; Work & Family=#BF9608; kaputt; Lila=#zzz",
    });
    expect([...config.calendarColors.colors]).toEqual([
      ["termine", "#9fc6e7"],
      ["holzmarkt / bamberg", "#c2c2c2"],
      ["work & family", "#bf9608"],
    ]);
    // Ein Tippfehler in den Farben hält HeyPi nicht auf; er wird gemeldet.
    expect(config.calendarColors.invalid).toEqual(["kaputt", "Lila=#zzz"]);
    expect(config).toMatchObject({
      monitorToken: "monitor-0123456789",
      calendarLocations: [google, "/var/lib/heypi/ferien.ics"],
      calendarSelf: ["florian@example.org", "zweite@example.org"],
      calendarRefreshMinutes: 15,
      timeZone: "Europe/Vienna",
      fakeCalendar: true,
    });
  });

  it("liest die Kalender, die langes OK an der Konsole ausblendet", () => {
    expect(loadConfig({ HEYPI_TOKEN: TOKEN }).consoleHide).toEqual([]);
    expect(loadConfig({ HEYPI_TOKEN: TOKEN, HEYPI_KONSOLE_AUSBLENDEN: " Work & Family ; ; Holzmarkt / Bamberg; work & family " }).consoleHide).toEqual([
      "Work & Family",
      "Holzmarkt / Bamberg",
    ]);
    expect(() => loadConfig({ HEYPI_TOKEN: TOKEN, HEYPI_KONSOLE_AUSBLENDEN: "x".repeat(201) })).toThrow(/zu lang/);
    const many = Array.from({ length: 21 }, (_, index) => `Kalender ${index}`).join(";");
    expect(() => loadConfig({ HEYPI_TOKEN: TOKEN, HEYPI_KONSOLE_AUSBLENDEN: many })).toThrow(/höchstens 20/);
  });

  it("nennt eine ungültige Kalender-Adresse nur mit ihrer Nummer", () => {
    const env = { HEYPI_TOKEN: TOKEN, HEYPI_KALENDER_ICS: "https://example.org/a.ics geheim-private-xyz" };
    expect(() => loadConfig(env)).toThrow("HEYPI_KALENDER_ICS: Eintrag 2 ist weder eine https-Adresse noch ein absoluter Dateipfad.");
    try {
      loadConfig(env);
    } catch (error) {
      expect(String(error)).not.toContain("geheim");
    }
  });

  it("liest alles aus der Umgebung", () => {
    const config = loadConfig({
      HEYPI_TOKEN: ` ${TOKEN} `,
      HEYPI_HOST: "0.0.0.0",
      HEYPI_PORT: "9000",
      MA_URL: "http://192.168.137.42:8095/",
      MA_TOKEN: "ma",
      MA_PLAYER: "Wohnzimmer",
      HEYPI_WEB_DIR: "/srv/web",
      HEYPI_FAKE_MUSIC: "1",
      HEYPI_LOG_LEVEL: "debug",
    });
    expect(config).toMatchObject({
      host: "0.0.0.0",
      port: 9000,
      token: TOKEN,
      musicAssistantUrl: "http://192.168.137.42:8095",
      musicAssistantToken: "ma",
      playerName: "Wohnzimmer",
      webDir: "/srv/web",
      fakeMusic: true,
      logLevel: "debug",
    });
  });

  it.each([
    [{}, "HEYPI_TOKEN fehlt"],
    [{ HEYPI_TOKEN: "kurz" }, "HEYPI_TOKEN fehlt oder ist kürzer als 16 Zeichen."],
    [{ HEYPI_TOKEN: TOKEN, HEYPI_PORT: "80000" }, "HEYPI_PORT"],
    [{ HEYPI_TOKEN: TOKEN, MA_URL: "ftp://pi" }, "MA_URL"],
    [{ HEYPI_TOKEN: TOKEN, HEYPI_LOG_LEVEL: "laut" }, "HEYPI_LOG_LEVEL"],
    [{ HEYPI_TOKEN: TOKEN, HEYPI_MONITOR_TOKEN: "kurz" }, "HEYPI_MONITOR_TOKEN ist kürzer"],
    [{ HEYPI_TOKEN: TOKEN, HEYPI_MONITOR_TOKEN: TOKEN }, "HEYPI_MONITOR_TOKEN muss sich"],
    [{ HEYPI_TOKEN: TOKEN, HEYPI_KALENDER_MINUTEN: "0" }, "HEYPI_KALENDER_MINUTEN"],
    [{ HEYPI_TOKEN: TOKEN, HEYPI_ZEITZONE: "Mitteleuropa" }, "HEYPI_ZEITZONE"],
    [{ HEYPI_TOKEN: TOKEN, HEYPI_KALENDER_ICH: "florian" }, "HEYPI_KALENDER_ICH"],
  ])("lehnt Unbrauchbares ab: %o", (env, message) => {
    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(() => loadConfig(env)).toThrow(message);
  });
});
