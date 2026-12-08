import { defineConfig } from "@playwright/test";

export const E2E_PORT = 8931;
export const E2E_TOKEN = "e2e-zugang-0123456789";
export const E2E_MONITOR_TOKEN = "e2e-monitor-0123456789";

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
  },
  webServer: {
    command: "node ../server/dist/heypi-server.mjs",
    url: `http://127.0.0.1:${E2E_PORT}/api/gesund`,
    reuseExistingServer: false,
    env: {
      HEYPI_TOKEN: E2E_TOKEN,
      HEYPI_PORT: String(E2E_PORT),
      HEYPI_MONITOR_TOKEN: E2E_MONITOR_TOKEN,
      HEYPI_FAKE_MUSIC: "1",
      HEYPI_FAKE_KALENDER: "1",
      HEYPI_WEB_DIR: "dist",
      HEYPI_LOG_LEVEL: "warn",
    },
  },
});
