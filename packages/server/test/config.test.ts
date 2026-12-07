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
    });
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
  ])("lehnt Unbrauchbares ab: %o", (env, message) => {
    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(() => loadConfig(env)).toThrow(message);
  });
});
