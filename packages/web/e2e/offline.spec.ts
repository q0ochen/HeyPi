import { spawn, type ChildProcess } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_STATUS_LINK, E2E_STATUS_PORT, E2E_TOKEN } from "../playwright.config";

// Eigener HeyPi-Server, den der Test abschalten kann: Geht die Web-App auch ohne den Pi auf?
const PORT = 8933;
const HOME = `http://127.0.0.1:${PORT}/`;
const STATUS_PAGE = `http://127.0.0.1:${E2E_STATUS_PORT}/`;

test.use({ serviceWorkers: "allow" });

let server: ChildProcess | null = null;
let webDir = "";

async function startHeyPi(): Promise<void> {
  server = spawn("node", ["../server/dist/heypi-server.mjs"], {
    env: { ...process.env, HEYPI_TOKEN: E2E_TOKEN, HEYPI_PORT: String(PORT), HEYPI_FAKE_MUSIC: "1", HEYPI_WEB_DIR: webDir, HEYPI_LOG_LEVEL: "warn", HEYPI_STATUSSEITE: STATUS_PAGE },
    stdio: "ignore",
  });
  await expect.poll(() => fetch(`${HOME}api/gesund`).then((response) => response.status, () => 0)).toBe(200);
}

async function stopHeyPi(): Promise<void> {
  const running = server;
  server = null;
  if (running === null) return;
  const gone = new Promise((resolve) => running.once("exit", resolve));
  running.kill("SIGKILL");
  await gone;
}

/** Öffnet HeyPi und wartet, bis sich der Service Worker die Oberfläche gemerkt hat. */
async function openOnce(page: Page): Promise<void> {
  await page.goto(`${HOME}#token=${E2E_TOKEN}`);
  await expect(page.locator(".pi a")).toHaveText("Pi: Alles in Ordnung");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

const remembered = (page: Page) =>
  page.evaluate(async () => {
    const cache = await caches.open("heypi-oberflaeche");
    return (await cache.keys()).map((request) => new URL(request.url).pathname).sort();
  });

test.beforeEach(async () => {
  webDir = mkdtempSync(join(tmpdir(), "heypi-web-"));
  cpSync("dist", webDir, { recursive: true });
  await startHeyPi();
});

test.afterEach(async ({ request }) => {
  await stopHeyPi();
  rmSync(webDir, { recursive: true, force: true });
  await request.post(`${STATUS_PAGE}stellen`, { data: { stufe: "gruen", text: "Alles in Ordnung" } });
});

test("geht auch auf, wenn der Pi weg ist, und zeigt dann Rot", async ({ page, request }) => {
  await openOnce(page);
  await stopHeyPi();
  await request.post(`${STATUS_PAGE}stellen`, { data: { stufe: "rot", text: "Nicht erreichbar seit 17:05 Uhr" } });
  await page.goto(HOME);
  await expect(page.locator(".pi a")).toHaveText("Pi: Nicht erreichbar seit 17:05 Uhr");
  await expect(page.locator(".pi a")).toHaveClass("rot");
  await expect(page.locator(".now")).toHaveText("HeyPi ist gerade nicht erreichbar.");
  // Gerade dann führt die Zeile zur Statusseite: Sie liegt nicht auf dem Pi.
  const [statusPage] = await Promise.all([page.waitForEvent("popup"), page.locator(".pi a").click()]);
  expect(statusPage.url()).toBe(E2E_STATUS_LINK);
  await statusPage.close();
  // Nichts aus der Schnittstelle landet im Gemerkten.
  expect((await remembered(page)).filter((path) => path !== "/" && !path.startsWith("/assets/"))).toEqual([]);

  // Der Pi ist wieder da: Die offene Seite merkt das von selbst.
  await startHeyPi();
  await request.post(`${STATUS_PAGE}stellen`, { data: { stufe: "gruen", text: "Alles in Ordnung" } });
  await expect(page.locator(".volume")).toHaveText(/^Lautstärke \d+ %$/, { timeout: 10_000 });
  await expect(page.locator(".pi a")).toHaveText("Pi: Alles in Ordnung");
});

test("wartet nicht auf einen Pi, der nie antwortet (unterwegs ohne VPN)", async ({ page }) => {
  await openOnce(page);
  await stopHeyPi();
  const silent: Server = createServer(() => undefined);
  await new Promise<void>((resolve) => silent.listen(PORT, "127.0.0.1", resolve));
  try {
    const start = Date.now();
    await page.goto(HOME);
    // Dem Pi geht es gut, nur dieses Gerät kommt nicht hin: grün, und oben steht, woran es liegt.
    await expect(page.locator(".pi a")).toHaveText("Pi: Alles in Ordnung");
    expect(Date.now() - start).toBeLessThan(6_000);
    await expect(page.locator(".now")).toHaveText("HeyPi ist gerade nicht erreichbar. Bist du im Heimnetz oder im VPN?", { timeout: 15_000 });
  } finally {
    silent.close();
    await page.goto("about:blank");
  }
});

test("sagt nach ein paar Sekunden Bescheid, wenn ein Knopf ins Leere geht (unterwegs ohne VPN)", async ({ page }) => {
  await openOnce(page);
  await stopHeyPi();
  const silent: Server = createServer(() => undefined);
  await new Promise<void>((resolve) => silent.listen(PORT, "127.0.0.1", resolve));
  try {
    await page.goto(HOME);
    const button = page.getByRole("button", { name: "Lauter" });
    await button.click();
    await expect(page.locator(".hint")).toHaveText("Einen Moment …");
    await expect(button).toBeDisabled();
    await expect(page.locator(".answer.latest .reply")).toHaveText("HeyPi ist gerade nicht erreichbar. Bist du im Heimnetz oder im VPN?", { timeout: 10_000 });
    await expect(button).toBeEnabled();
  } finally {
    silent.close();
    await page.goto("about:blank");
  }
});

test("nimmt nach einem Update sofort die neue Fassung und räumt die alte weg", async ({ page }) => {
  await openOnce(page);
  const before = await remembered(page);
  // Neue Fassung auf dem Pi: andere Datei, andere Seite. HeyPi liest die Liste der Dateien beim Start.
  const assets = join(webDir, "assets");
  const script = readdirSync(assets).find((name) => /^index-.*\.js$/.test(name)) ?? "";
  renameSync(join(assets, script), join(assets, "index-NEUEFASSUNG.js"));
  const html = readFileSync(join(webDir, "index.html"), "utf8");
  writeFileSync(join(webDir, "index.html"), html.replaceAll(script, "index-NEUEFASSUNG.js").replace("<title>HeyPi</title>", "<title>HeyPi neu</title>"));
  await stopHeyPi();
  await startHeyPi();

  await page.goto(HOME);
  await expect(page).toHaveTitle("HeyPi neu");
  await expect(page.locator(".pi a")).toHaveText("Pi: Alles in Ordnung");
  await expect.poll(() => remembered(page)).toEqual(before.map((path) => path.replace(script, "index-NEUEFASSUNG.js")).sort());
  await stopHeyPi();
  await page.goto(HOME);
  await expect(page).toHaveTitle("HeyPi neu");
});

test("lässt Monitor und Konsole in Ruhe", async ({ page }) => {
  await openOnce(page);
  await page.goto(`${HOME}monitor`);
  await expect(page).toHaveTitle(/Monitor/);
  expect((await remembered(page)).some((path) => path.includes("monitor"))).toBe(false);
  await stopHeyPi();
  await expect(page.goto(`${HOME}monitor`)).rejects.toThrow();
});
