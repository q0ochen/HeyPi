import { createHmac } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

export const E2E_PORT = 8931;
export const E2E_TOKEN = "e2e-zugang-0123456789";
export const E2E_MONITOR_TOKEN = "e2e-monitor-0123456789";
/** Attrappe der Statusseite (e2e/statusseite.mjs): liefert die Statuszeile und lässt sich im Test umstellen. */
export const E2E_STATUS_PORT = 8932;
/** Wohin die Statuszeile führt: mit dem aus dem Zugangsschlüssel abgeleiteten Schlüssel für die Einblicke (hier ein zweites Mal gerechnet). */
export const E2E_STATUS_LINK = `http://127.0.0.1:${E2E_STATUS_PORT}/#einblicke=${createHmac("sha256", E2E_TOKEN).update("heypi statusseite einblicke").digest("hex")}`;
/** Vermerk für „Pi neu starten“: Der Test sieht nach, ob der Server ihn anlegt (auf dem Pi startet dann systemd neu). */
// Fester Name: Die Tests laufen in einem anderen Prozess als der Server, der diese Datei auch liest.
export const E2E_REBOOT_FILE = join(tmpdir(), `heypi-e2e-neustart-${E2E_PORT}`);
/** „Powerline neu starten“: der Vermerk des Servers und die Datei, in die auf dem Pi heypi-powerline.service schreibt (hier der Test). */
export const E2E_POWERLINE_FILE = join(tmpdir(), `heypi-e2e-powerline-${E2E_PORT}`);
export const E2E_POWERLINE_STATE = join(tmpdir(), `heypi-e2e-powerline-${E2E_PORT}.json`);

// Testet die gebaute Web-App und den Monitor gegen den gebündelten Server mit Musik- und Kalender-Attrappe (vorher: npm run build).
// Google Chrome ist hier und auf den GitHub-Rechnern installiert; Playwright muss keinen Browser laden.
export default defineConfig({
  testDir: "e2e",
  timeout: 20_000,
  // Alle Tests teilen sich einen Server mit derselben Attrappe.
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://127.0.0.1:${E2E_PORT}`,
    channel: "chrome",
    locale: "de-DE",
    // page.route sieht sonst nicht alles; nur die Tests in offline.spec.ts lassen den Service Worker zu.
    serviceWorkers: "block",
  },
  webServer: [
    {
      command: "node e2e/statusseite.mjs",
      url: `http://127.0.0.1:${E2E_STATUS_PORT}/?json`,
      reuseExistingServer: false,
      env: { PORT: String(E2E_STATUS_PORT) },
    },
    {
      command: "node ../server/dist/heypi-server.mjs",
      url: `http://127.0.0.1:${E2E_PORT}/api/gesund`,
      reuseExistingServer: false,
      env: {
        HEYPI_TOKEN: E2E_TOKEN,
        HEYPI_PORT: String(E2E_PORT),
        HEYPI_MONITOR_TOKEN: E2E_MONITOR_TOKEN,
        HEYPI_FAKE_MUSIC: "1",
        HEYPI_FAKE_KALENDER: "1",
        // Eigene Farbe wie aus Google Kalender (hell → dunkle Schrift); „Florian“ behält die Farbe nach der Reihenfolge.
        HEYPI_KALENDER_FARBEN: "schule=#FAD165; Gibt es nicht=#000000",
        HEYPI_WEB_DIR: "dist",
        HEYPI_LOG_LEVEL: "warn",
        HEYPI_NEUSTART_DATEI: E2E_REBOOT_FILE,
        // Erfundene Adresse des Adapters; die echte steht nur auf dem Pi.
        HEYPI_POWERLINE: "02:00:5e:10:00:01",
        HEYPI_POWERLINE_DATEI: E2E_POWERLINE_FILE,
        HEYPI_POWERLINE_STAND: E2E_POWERLINE_STATE,
        // Langes OK an der Konsole blendet diesen Kalender aus und wieder ein.
        HEYPI_KONSOLE_AUSBLENDEN: "schule",
        // Wetter in der Konsole: Die Tests rufen direkt von 127.0.0.1 an, das gilt hier als Sonneberg.
        HEYPI_ORTE: "Sonneberg 127.0.0.0/8 50.35 11.17",
        HEYPI_FAKE_WETTER: "1",
        HEYPI_STATUSSEITE: `http://127.0.0.1:${E2E_STATUS_PORT}/`,
      },
    },
  ],
});
