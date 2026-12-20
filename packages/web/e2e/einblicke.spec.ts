import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_TOKEN } from "../playwright.config";

// Die ganze Kette mit der echten Statusseite (PHP aus status/web): HeyPi leitet aus dem Zugangsschlüssel einen zweiten ab, der Pi
// meldet dessen Fingerabdruck, und nur der Link aus HeyPi öffnet die Werte hinter der Zeile.
const PAGE_PORT = 8934;
const HEYPI_PORT = 8935;
const STATUS_PAGE = `http://127.0.0.1:${PAGE_PORT}/`;
const HEYPI = `http://127.0.0.1:${HEYPI_PORT}/`;
const REPORT_KEY = "meldeschluessel-nur-fuer-den-test";

// Auf den GitHub-Rechnern gibt es PHP; dort soll der Test lieber scheitern als still ausfallen.
test.skip(() => !process.env.CI && spawnSync("php", ["-v"]).status !== 0, "PHP fehlt auf diesem Rechner");

const services = ["heypi", "music-assistant", "heypi-squeezelite", "cups", "nginx", "radicale", "gmx2gmail"];
const GOOD = {
  format: 1, laeuft: 66_000, sauber: true, last: 0.31, kerne: 4, temperatur: 51.6, temperatur_dauer: 51.1, drossel: 0,
  ram_gesamt: 7818, ram_frei: 6409, sd_gesamt: 29_000, sd_frei: 12_200, sd_schreibbar: true, fehler_sd: 0, fehler_platte: 0, fehler_speicher: 0,
  netz: "kabel", netz_alter: 8, netz_dauer: 30_000, stoerungen: 0, stoerung_alter: 31_000,
  dienste: Object.fromEntries(services.map((name) => [name, "active"])), ausgefallen: 0,
};
/** Alles auf einmal kaputt: die längsten Texte auf der Seite. */
const BAD = {
  ...GOOD, sauber: false, laeuft: 4000, last: 5.2, temperatur: 84.2, temperatur_dauer: 82, drossel: 0x50005, ram_frei: 300, sd_frei: 900, fehler_sd: 3, fehler_platte: 2,
  netz: "ausweich", stoerungen: 12, stoerung_alter: 100_000, ausgefallen: 3, dienste: { ...GOOD.dienste, "music-assistant": "failed", radicale: "failed" },
};

let dir = "";
const running: ChildProcess[] = [];

async function start(command: string, args: string[], url: string, env: Record<string, string> = {}): Promise<ChildProcess> {
  const child = spawn(command, args, { env: { ...process.env, ...env }, stdio: "ignore" });
  running.push(child);
  await expect.poll(() => fetch(url).then((response) => response.status, () => 0)).toBe(200);
  return child;
}

async function stop(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const gone = new Promise((resolve) => child.once("exit", resolve));
  child.kill("SIGKILL");
  await gone;
}

const startHeyPi = () =>
  start("node", ["../server/dist/heypi-server.mjs"], `${HEYPI}api/gesund`, {
    HEYPI_TOKEN: E2E_TOKEN, HEYPI_PORT: String(HEYPI_PORT), HEYPI_FAKE_MUSIC: "1", HEYPI_WEB_DIR: "dist", HEYPI_LOG_LEVEL: "warn", HEYPI_STATUSSEITE: STATUS_PAGE,
  });

/** Was der statusmelder auf dem Pi tut: den Fingerabdruck bei HeyPi holen und mit den Werten melden. */
async function report(values: object, withFingerprint = true): Promise<void> {
  const { einblicke } = (await (await fetch(`${HEYPI}api/statusseite`)).json()) as { einblicke: string };
  const response = await fetch(`${STATUS_PAGE}melden.php`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Statusmelder-Schluessel": REPORT_KEY },
    body: JSON.stringify(withFingerprint ? { ...values, einblicke } : values),
  });
  expect(response.status).toBe(200);
}

/** Lässt die letzte Meldung schon eine Weile her sein. */
function age(seconds: number): void {
  const file = join(dir, "daten", "stand.json");
  const state = JSON.parse(readFileSync(file, "utf8")) as { empfangen: number };
  writeFileSync(file, JSON.stringify({ ...state, empfangen: state.empfangen - seconds }));
}

const insights = (page: Page) => page.locator(".einblicke");

/** Der abgeleitete Schlüssel, wie ihn der Link in HeyPi mitbringt. */
async function linkFromHeyPi(page: Page): Promise<string> {
  await page.goto(`${HEYPI}#token=${E2E_TOKEN}`);
  await expect(page.locator(".pi a")).toHaveAttribute("href", /#einblicke=[0-9a-f]{64}$/);
  return (await page.locator(".pi a").getAttribute("href"))!;
}

test.beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "heypi-statusseite-"));
  cpSync("../../status/web", dir, { recursive: true });
  mkdirSync(join(dir, "daten"), { recursive: true });
  writeFileSync(join(dir, "daten", "schluessel.txt"), createHash("sha256").update(REPORT_KEY).digest("hex"));
  await Promise.all([start("php", ["-S", `127.0.0.1:${PAGE_PORT}`, "-t", dir], `${STATUS_PAGE}robots.txt`), startHeyPi()]);
});

test.afterEach(async () => {
  await Promise.all(running.splice(0).map(stop));
  rmSync(dir, { recursive: true, force: true });
});

test("zeigt die Werte, wenn man aus HeyPi kommt, sonst nur die Zeile", async ({ page, context, browser }) => {
  const errors: string[] = [];
  context.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  await report(GOOD);

  // Wer nur die Adresse kennt, sieht die Zeile, und auch im Quelltext steht nicht mehr.
  const stranger = await browser.newContext();
  const outside = await stranger.newPage();
  const response = await outside.goto(STATUS_PAGE);
  await expect(outside.locator("h1")).toHaveText("Alles in Ordnung");
  await expect(insights(outside)).toHaveCount(0);
  expect(await response!.text()).not.toMatch(/Temperatur|52 °C|Music Assistant/);

  await page.goto(`${HEYPI}#token=${E2E_TOKEN}`);
  await expect(page.locator(".pi a")).toHaveText("Pi: Alles in Ordnung");
  const [statusPage] = await Promise.all([page.waitForEvent("popup"), page.locator(".pi a").click()]);
  await expect(insights(statusPage)).toBeVisible();
  await expect(statusPage.locator("h1")).toHaveText("Alles in Ordnung");
  await expect(insights(statusPage)).toContainText("Temperatur 52 °C Grenze 80 °C");
  await expect(insights(statusPage)).toContainText("Verbindung Kabel");
  await expect(insights(statusPage)).toContainText("7 von 7 laufen");
  // Der Schlüssel verschwindet aus der Adresszeile; dieser Browser merkt ihn sich.
  expect(statusPage.url()).toBe(STATUS_PAGE);
  await statusPage.reload();
  await expect(insights(statusPage)).toBeVisible();
  const direct = await context.newPage();
  await direct.goto(STATUS_PAGE);
  await expect(insights(direct)).toBeVisible();
  expect(errors).toEqual([]);
  await stranger.close();
});

test.describe("der Pi ist weg", () => {
  test.use({ serviceWorkers: "allow" });

  test("öffnet die Einblicke auch dann, mit den letzten Werten", async ({ page }) => {
    await report(GOOD);
    await page.goto(`${HEYPI}#token=${E2E_TOKEN}`);
    await expect(page.locator(".pi a")).toHaveText("Pi: Alles in Ordnung");
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await stop(running[1]);
    age(1000);
    await page.goto(HEYPI);
    await expect(page.locator(".pi a")).toHaveText(/^Pi: Nicht erreichbar seit /);
    const [statusPage] = await Promise.all([page.waitForEvent("popup"), page.locator(".pi a").click()]);
    await expect(insights(statusPage)).toContainText("Temperatur 52 °C");
    await expect(statusPage.locator("h1")).toHaveText(/^Nicht erreichbar seit /);
    await expect(statusPage.locator("main")).toContainText("Die letzten Werte vor dem Ausfall:");
  });
});

test("ein falscher Schlüssel öffnet nichts und wird vergessen", async ({ page }) => {
  await report(GOOD);
  await page.goto(`${STATUS_PAGE}#einblicke=${"0".repeat(64)}`);
  await expect(page.locator("main")).toContainText("Mit diesem Schlüssel gehen die Einblicke nicht auf.");
  await expect(insights(page)).toHaveCount(0);
  await page.reload();
  await expect(page.locator("h1")).toHaveText("Alles in Ordnung");
  await expect(page.locator("main")).not.toContainText("Einblicke");
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});

test("wartet, bis der Pi den Fingerabdruck gemeldet hat, und hält sich dann von selbst frisch", async ({ page, context }) => {
  const link = await linkFromHeyPi(page);
  await report(GOOD, false);
  await context.clock.install();
  let requests = 0;
  page.on("request", (request) => void (request.url() === STATUS_PAGE && requests++));
  await page.goto(link);
  await expect(page.locator("main")).toContainText("Die Einblicke kommen mit der nächsten Meldung des Pi");
  expect(requests).toBe(2); // die Seite selbst und einmal mit dem Schlüssel

  await report(GOOD);
  await context.clock.runFor(60_000);
  await expect(insights(page)).toContainText("Temperatur 52 °C");
  await report(BAD);
  await context.clock.runFor(60_000);
  await expect(page.locator("h1")).toHaveText("SD-Karte meldet Fehler");
  await expect(page.locator("h1")).toHaveClass("orange");
  await expect(page).toHaveTitle(/^🟠 1337-Pi: SD-Karte meldet Fehler/);
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", /b45309/);
  await expect(insights(page).locator(".auffaellig").first()).toContainText("Temperatur 84 °C");
  expect(requests).toBe(4);

  // Im Hintergrund fragt die Seite nicht; kommt man zurück, gleich.
  const visibility = (state: string) =>
    page.evaluate((value) => {
      Object.defineProperty(document, "visibilityState", { value, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
  await visibility("hidden");
  await context.clock.runFor(300_000);
  expect(requests).toBe(4);
  await report(GOOD);
  await visibility("visible");
  await expect(page.locator("h1")).toHaveText("Alles in Ordnung");
  expect(requests).toBe(5);
});

test("sagt es, wenn die Anzeige nicht mehr aktuell ist", async ({ page, context }) => {
  const link = await linkFromHeyPi(page);
  await report(GOOD);
  await context.clock.install();
  await page.goto(link);
  await expect(insights(page)).toBeVisible();
  await expect(page.locator(".getrennt")).toBeHidden();
  await page.route(STATUS_PAGE, (route) => route.abort());
  await context.clock.runFor(60_000);
  await expect(page.locator(".getrennt")).toBeVisible();
  await page.unroute(STATUS_PAGE);
  await context.clock.runFor(60_000);
  await expect(page.locator(".getrennt")).toBeHidden();
  await expect(insights(page)).toBeVisible();
});

for (const width of [320, 390, 1280]) {
  test(`passt bei ${width} px Breite, auch wenn alles auf einmal klemmt`, async ({ page }) => {
    const link = await linkFromHeyPi(page);
    await page.setViewportSize({ width, height: 800 });
    for (const values of [GOOD, BAD]) {
      await report(values);
      await page.goto("about:blank");
      await page.goto(link);
      await expect(insights(page)).toBeVisible();
      // Nichts ragt seitlich heraus: keine Schrift aus ihrer Karte, nichts aus dem Bild.
      const outside = await page.evaluate(() => {
        const found: string[] = [];
        for (const card of document.querySelectorAll(".karte")) {
          const style = getComputedStyle(card);
          const right = card.getBoundingClientRect().right - parseFloat(style.paddingRight);
          const texts = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
          while (texts.nextNode()) {
            const text = texts.currentNode;
            if (text.parentElement!.closest(".nurvorlesen") !== null || text.textContent!.trim() === "") continue;
            const range = document.createRange();
            range.selectNodeContents(text);
            // Eine Pixelbreite Spiel: Nachkommastellen und Leerzeichen am Zeilenende.
            if (range.getBoundingClientRect().right > right + 1) found.push(text.textContent!.trim());
          }
        }
        if (document.documentElement.scrollWidth > document.documentElement.clientWidth) found.push("die Seite lässt sich quer schieben");
        return found;
      });
      expect(outside).toEqual([]);
    }
  });
}
