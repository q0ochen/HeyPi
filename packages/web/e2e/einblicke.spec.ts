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

// onedrive und dateifach sind zusammen ein Eintrag: das Dateifach.
const services = ["heypi", "music-assistant", "heypi-squeezelite", "cups", "nginx", "radicale", "gmx2gmail", "onedrive", "dateifach"];
const GOOD = {
  format: 1, laeuft: 66_000, sauber: true, last: 0.31, kerne: 4, temperatur: 51.6, temperatur_dauer: 51.1, drossel: 0,
  ram_gesamt: 7818, ram_frei: 6409, sd_gesamt: 29_000, sd_frei: 12_200, sd_schreibbar: true, fehler_sd: 0, fehler_platte: 0, fehler_speicher: 0,
  netz: "kabel", netz_alter: 8, netz_dauer: 30_000, stoerungen: 0, stoerung_alter: 31_000, stoerungen_tag: [[31_000, 31_000]],
  dienste: Object.fromEntries(services.map((name) => [name, "active"])), ausgefallen: 0, start: "6f1c2e0a", platte_gesamt: 500_107, platte_frei: 266_776,
  // Pi-Abbild vor drei Tagen, Kontakte heute früh, die Websites und die Kalender vorgestern
  sicherungen: {
    abbild: { uhr: "an", aktiv: false, ergebnis: "ok", abbilder: 2, gut_alter: 3 * 86_400, lauf_alter: 3 * 86_400 - 1500, dauer: 1500, abstand: 7, uhr_in: 50_000 },
    kontakte: { uhr: "an", aktiv: false, ergebnis: "ok", kopie: "ok", alter: 30_000, karten: 870, uhr_in: 56_000 },
    backupdrive: { uhr: "an", aktiv: false, ergebnis: "ok", lauf_alter: 29_400, gut_alter: 29_400, karten: 870, staende: 2, angemeldet: true, uhr_in: 57_000 },
    websites: { staende: 1, tage: 2, alter: 2 * 86_400 + 3000, bytes: 31_397_384, datenbanken: 3, dateien: 2913, ergebnis: "vollstaendig", versuch_alter: 2 * 86_400 + 2998 },
    kalender: { uhr: "an", staende: 1, tage: 2, alter: 2 * 86_400 + 6000, kalender: 9, eintraege: 13_540, ergebnis: "vollstaendig", versuch_alter: 2 * 86_400 + 6000 },
    platte: "da",
  },
};
/** Alles auf einmal kaputt: die längsten Texte auf der Seite. */
const BAD = {
  ...GOOD, sauber: false, laeuft: 4000, last: 5.2, temperatur: 84.2, temperatur_dauer: 82, drossel: 0x50005, ram_frei: 300, sd_frei: 900, platte_frei: 24_999, fehler_sd: 3, fehler_platte: 2,
  netz: "ausweich", stoerungen: 12, stoerung_alter: 100_000, ausgefallen: 3, dienste: { ...GOOD.dienste, "music-assistant": "failed", radicale: "failed", dateifach: "failed" },
  sicherungen: {
    abbild: { uhr: "aus", aktiv: false, ergebnis: "fehler", grund: "abbild", abbilder: 1, gut_alter: 12 * 86_400, lauf_alter: 4000, dauer: 30, abstand: 7 },
    kontakte: { uhr: "aus", aktiv: false, ergebnis: "ok", kopie: "uebersprungen", alter: 30_000, karten: 870 },
    backupdrive: { uhr: "aus", aktiv: false, ergebnis: "fehler", schritt: "hochladen", lauf_alter: 4000, gut_alter: 3 * 86_400, karten: 870, staende: 30, angemeldet: false },
    websites: { staende: 4, tage: 12, alter: 12 * 86_400 + 3000, bytes: 99_999_999, ergebnis: "unvollstaendig", versuch_alter: 4000, luecken: 12 },
    kalender: { uhr: "aus", staende: 12, tage: 45, alter: 45 * 86_400 + 3000, kalender: 999, eintraege: 99_999_999, ergebnis: "unvollstaendig", versuch_alter: 4000, luecken: 999 },
    platte: "steckt",
  },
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
const day = (page: Page) => page.locator(".tag");
/** Was im Tagesverlauf hinter „Temperatur“ und „Internet“ steht; beim Ablesen etwas anderes als sonst. */
const dayValues = (page: Page) =>
  page.evaluate(() => Array.from(document.querySelectorAll(".tag .wert")).filter((value) => getComputedStyle(value).visibility === "visible").map((value) => value.textContent));

/**
 * Schreibt der Statusseite einen ganzen Tag ins Gedächtnis: `ways` sind die Wege ins Internet, jeweils ab so vielen Minuten vor jetzt,
 * `runs` die Läufe des Pi-Abbilds (Beginn und Ende in Minuten vor jetzt, Ende `null`: läuft noch), `restarts` die Neustarts (Start und
 * letzte Meldung davor in Minuten vor jetzt, Sekunden aus oder `null`, sauber heruntergefahren).
 */
async function remember(
  ways: [minutesAgo: number, way: string][],
  degrees: (hoursAgo: number) => number,
  runs: [beginMinutesAgo: number, endMinutesAgo: number | null, result: string][] = [],
  restarts: [startMinutesAgo: number, offSeconds: number | null, clean: boolean | null, lastReportMinutesAgo: number][] = [],
): Promise<number> {
  // Alle 10 Minuten rückt der Verlauf ein Fach weiter; mitten im Test soll das nicht sein. Kam die Meldung kurz vor dem
  // Wechsel, gilt sie nach dem Warten als eben empfangen – sonst fehlte der Kurve das laufende Fach (25.12., 2:00 Uhr).
  const left = 600_000 - (Date.now() % 600_000);
  const waited = left < 8000;
  if (waited) await new Promise((resolve) => setTimeout(resolve, left + 100));
  const file = join(dir, "daten", "stand.json");
  const state = JSON.parse(readFileSync(file, "utf8")) as { empfangen: number; tag: object };
  const now = waited ? Math.floor(Date.now() / 1000) : state.empfangen;
  const slot = Math.floor(now / 600);
  const temperatur = Object.fromEntries(Array.from({ length: 144 }, (_, ago) => [slot - ago, degrees(ago / 6)]));
  const wege = ways.map(([minutesAgo, way]) => [now - minutesAgo * 60, way]);
  const sicherungen = runs.map(([begin, end, result]) => [now - begin * 60, end === null ? null : now - end * 60, result]);
  const neustarts = restarts.map(([start, off, clean, last], i) => [now - start * 60, off, clean, now - last * 60, `bbbb000${i}`]);
  writeFileSync(file, JSON.stringify({ ...state, empfangen: now, tag: { seit: now - 200_000, temperatur, wege, stoerungen: [[now - 31_000, now - 31_000]], sicherungen, neustarts } }));
  return now;
}
/** Uhrzeit wie auf der Statusseite, `minutesAgo` vor `now`. */
const clockTime = (now: number, minutesAgo: number) =>
  new Date((now - minutesAgo * 60) * 1000).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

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
  expect(await response!.text()).not.toMatch(/Temperatur|52 °C|Music Assistant|Letzte 24 Stunden|Pi-Abbild|Kontakte|870/);

  await page.goto(`${HEYPI}#token=${E2E_TOKEN}`);
  await expect(page.locator(".pi a")).toHaveText("Pi: Alles in Ordnung");
  const [statusPage] = await Promise.all([page.waitForEvent("popup"), page.locator(".pi a").click()]);
  await expect(insights(statusPage)).toBeVisible();
  await expect(statusPage.locator("h1")).toHaveText("Alles in Ordnung");
  await expect(insights(statusPage)).toContainText("Temperatur 52 °C Grenze 80 °C");
  await expect(insights(statusPage)).toContainText("Verbindung Kabel");
  await expect(insights(statusPage)).toContainText("8 von 8 laufen");
  await expect(insights(statusPage).locator(".dienste li").last()).toHaveText("Dateifach läuft");
  const backups = insights(statusPage).locator(".karte", { hasText: "Sicherungen" });
  await expect(backups).toContainText(/Pi-Abbild \d\d\.\d\d\.\d{4}, \d\d:\d\d Uhr Dauer 25 Min\./);
  // BackupDrive steht direkt unter den Kontakten (Florian, 23.12.2026), die Websites darunter, darunter die Kalender (Florian, 24.12.2026).
  await expect(backups.locator("li .name")).toHaveText(["Pi-Abbild", "Kontakte", "BackupDrive", "Websites", "Kalender", "USB-Platte"]);
  await expect(backups.locator("li").nth(2)).toHaveText(/^BackupDrive (gestern, )?\d\d:\d\d Uhr 870 Karten in OneDrive · 2 Stände$/);
  await expect(backups.locator("li").nth(3)).toHaveText(/^Websites \d\d\.\d\d\.\d{4}, \d\d:\d\d Uhr 31,4 MB · 3 Datenbanken, 2913 Dateien · 1 Stand · nächstes am \d\d\.\d\d\.$/);
  await expect(backups.locator("li").nth(3)).not.toHaveClass(/auffaellig/);
  // Der nächste Stand kommt ab dem Ersten des nächsten Monats; am Monatsanfang ist er schon fällig, dann beim nächsten Lauf.
  await expect(backups.locator("li").nth(4)).toHaveText(
    /^Kalender \d\d\.\d\d\.\d{4}, \d\d:\d\d Uhr 9 Kalender, 13\.540 Einträge · 1 Stand · nächster (ab \d\d\.\d\d\.|(heute|morgen), \d\d:\d\d\sUhr)$/,
  );
  await expect(backups.locator("li").nth(4)).not.toHaveClass(/auffaellig/);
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

test("zeigt die letzten 24 Stunden, abzulesen mit Maus und Pfeiltasten", async ({ page, context }) => {
  const link = await linkFromHeyPi(page);
  await report(GOOD);
  const now = await remember([[3000, "kabel"], [300, "notweg"], [270, "kabel"]], (hoursAgo) => (hoursAgo > 10 ? 60.4 : 50.2));
  await context.clock.install();
  await page.goto(link);
  await expect(day(page)).toBeVisible();
  expect(await dayValues(page)).toEqual(["50 bis 60 °C", "30 Min. über WLAN 1 Störung"]);
  await expect(day(page).locator(".legende")).toHaveText("KabelWLANStörung");
  // Die Kurve läuft von links nach rechts durch, die Temperaturen der Skala passen dazu.
  await expect(day(page).locator(".kurve path")).toHaveAttribute("d", /^M5 [\d.]+h\.1(L[\d.]+ [\d.]+){143}$/);
  await expect(day(page).locator(".linie")).toHaveText(["50 °C", "60 °C"]);

  const fallback = (await day(page).locator(".band .notweg").boundingBox())!;
  await page.mouse.move(fallback.x + fallback.width / 2, fallback.y + fallback.height / 2);
  const reading = await dayValues(page);
  // Die Zeit, auf die man zeigt, steht einmal oben; in den Zeilen nur die Werte und die Zeit von dem, was geschah.
  expect(reading).toEqual(["höchstens 50,2 °C", `WLAN ${clockTime(now, 300)}–${clockTime(now, 270)} Uhr`]);
  // innerText: Die Überschrift, die gerade nicht gilt, ist ausgeblendet (hidden), steht aber im Text.
  await expect(day(page).locator("h2")).toHaveText(/^(Heute|Gestern), \d\d:\d0–\d\d:\d0 Uhr$/, { useInnerText: true });
  await expect(day(page).locator(".band .zeiger")).toBeVisible();
  const slot = Number(await day(page).locator(".angaben").getAttribute("data-fach"));
  // Das Auffrischen nimmt einem die Stelle nicht weg, auch nicht mit der Tastatur.
  const refresh = async () => {
    await page.evaluate(() => (document.querySelector("main")!.id = "vorher"));
    await context.clock.runFor(60_000);
    await expect(page.locator("main#vorher")).toHaveCount(0);
  };
  await refresh();
  expect(await dayValues(page)).toEqual(reading);
  await page.mouse.move(5, 5);
  expect(await dayValues(page)).toEqual(["50 bis 60 °C", "30 Min. über WLAN 1 Störung"]);
  await expect(day(page).locator("h2")).toHaveText("Letzte 24 Stunden", { useInnerText: true });

  // Mit der Tastatur geht es an derselben Stelle weiter, in Schritten zu 10 Minuten.
  while ((await page.evaluate(() => document.activeElement?.className)) !== "angaben") await page.keyboard.press("Tab");
  await page.keyboard.press("ArrowRight");
  expect(await dayValues(page)).toEqual(["höchstens 50,2 °C", expect.stringMatching(/^WLAN |^Kabel$/)]);
  await expect(day(page).locator(".angaben")).toHaveAttribute("data-fach", String(slot + 1));
  await refresh();
  for (let step = 0; step < 200; step++) await page.keyboard.press("ArrowLeft");
  expect(await dayValues(page)).toEqual(["höchstens 60,4 °C", "Kabel"]);
  // Das erste Fach beginnt 143 Fächer vor dem laufenden – gestern, in den letzten 10 Minuten vor Mitternacht aber heute um 0 Uhr.
  const first = (Math.floor(now / 600) - 143) * 600;
  const date = (seconds: number) => new Date(seconds * 1000).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });
  const span = `${clockTime(first + 600, 10)}–${clockTime(first + 600, 0)} Uhr`;
  await expect(day(page).locator("h2")).toHaveText(`${date(first) === date(now) ? "Heute" : "Gestern"}, ${span}`, { useInnerText: true });
  await expect(day(page).locator(".angaben")).toHaveAttribute("data-fach", "0");
});

test("zeigt eine laufende Sicherung, auch im Verlauf", async ({ page, context }) => {
  const link = await linkFromHeyPi(page);
  const step = "Schritt 2 von 5: System kopieren: 8,1 GB von etwa 15,1 GB";
  await report({ ...GOOD, sicherungen: { ...GOOD.sicherungen, abbild: { uhr: "an", aktiv: true, ergebnis: "laeuft", abbilder: 0, lauf_alter: 1500, abstand: 7, uhr_in: 50_000, schritt: step } } });
  await context.clock.install();
  await page.goto(link);
  await expect(page.locator("h1")).toHaveText("Alles in Ordnung");
  const card = insights(page).locator(".karte", { hasText: "Sicherungen" });
  await expect(card.locator("li").first()).toHaveText(/^Pi-Abbild läuft seit (gestern, )?\d\d:\d\d Uhr Schritt 2 von 5: System kopieren, 8,1 von 15,1 GB$/);
  await expect(card.locator(".balken span")).toHaveAttribute("style", "width:53.6%");
  await expect(card).toContainText("Kontakte");
  await expect(card).toContainText("USB-Platte angeschlossen");
  // Im Verlauf eine eigene Spur, mit dem Finger oder der Maus abzulesen.
  const values = await dayValues(page);
  expect(values).toHaveLength(3);
  expect(values[2]).toMatch(/^läuft seit \d\d:\d\d Uhr$/);
  const run = (await day(page).locator(".spur .lauf").boundingBox())!;
  expect(run.width).toBeGreaterThanOrEqual(4);
  await page.mouse.move(run.x + run.width / 2, run.y + run.height / 2);
  expect((await dayValues(page))[2]).toMatch(/^läuft seit \d\d:\d\d Uhr$/);
  await expect(day(page).locator(".spur .zeiger")).toBeVisible();
  // Die Legende nennt alles, was zu sehen ist, auch die Spur.
  await expect(day(page).locator(".legende")).toHaveText(/^(Kabel)?StörungPi-Abbild$/);
});

test("zeigt einen Neustart als Neustart, nicht als unbekannt", async ({ page, context }) => {
  const link = await linkFromHeyPi(page);
  await report(GOOD);
  // Sauber heruntergefahren 181 Minuten vor jetzt, 40 Sekunden aus, 70 Sekunden später kannte der Wächter den Weg wieder.
  const now = await remember([[3000, "kabel"], [179, "unbekannt"], [178, "kabel"]], () => 50.2, [], [[180, 40, true, 182]]);
  await context.clock.install();
  await page.goto(link);
  // Die Einblicke holt die Seite erst nach dem Laden; vorher gibt es den Verlauf noch nicht.
  await expect(day(page)).toBeVisible();
  expect(await dayValues(page)).toEqual(["50 °C", "immer über Kabel 1 Neustart · 1 Störung"]);
  await expect(day(page).locator(".legende")).toHaveText("KabelNeustartStörung");
  const mark = (await day(page).locator(".band .neustart").boundingBox())!;
  const band = (await day(page).locator(".band").boundingBox())!;
  // Zwei Minuten von 24 Stunden wären unsichtbar schmal; die Marke ragt über das Band hinaus.
  expect(mark.width).toBeGreaterThanOrEqual(3);
  expect(mark.height).toBeGreaterThan(band.height);
  // Die Marke ist breiter als die zwei Minuten; abgelesen wird, wo sie anfängt.
  await page.mouse.move(mark.x + 0.5, mark.y + mark.height / 2);
  const off = clockTime(now - 40, 180);
  expect((await dayValues(page))[1]).toBe(`Neustart ${off}–${clockTime(now, 178)} Uhr`);
  // Im Abschnitt Auslastung der fünfte Balken: die USB-Platte.
  await expect(insights(page).locator(".karte", { hasText: "Auslastung" }).locator("li").nth(4)).toHaveText("USB-Platte 233 von 500 GB 266 GB frei");
});

test.describe("am Handy", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } });

  test("liest der Finger im Verlauf ab, und hochschieben geht trotzdem", async ({ page, context }) => {
    const link = await linkFromHeyPi(page);
    await report(GOOD);
    await remember([[3000, "kabel"], [700, "notweg"], [670, "kabel"], [400, "still"], [340, "kabel"]], (hoursAgo) => (hoursAgo > 12 ? 60.4 : 50.2));
    await context.clock.install();
    let requests = 0;
    page.on("request", (request) => void (request.url() === STATUS_PAGE && requests++));
    await page.goto(link);
    await expect(day(page)).toBeVisible();
    const summary = ["50 bis 60 °C", "30 Min. über WLAN, 60 Min. ohne Meldung 1 Störung"];
    expect(await dayValues(page)).toEqual(summary);
    const curve = (await day(page).locator(".kurve").boundingBox())!;
    const touch = await context.newCDPSession(page);
    const finger = async (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) => {
      await touch.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: curve.x + x, y: curve.y + y }] });
    };
    // Quer über die Kurve: Die Karte bleibt stehen, die Werte wandern mit und bleiben nach dem Loslassen da.
    const height = (await day(page).boundingBox())!.height;
    await finger("touchStart", 20, 40);
    await expect.poll(async () => (await dayValues(page))[0]).toBe("höchstens 60,4 °C");
    // Solange der Finger drauf ist, wartet das Auffrischen.
    await context.clock.runFor(60_000);
    expect(requests).toBe(2);
    for (let x = 30; x <= curve.width - 20; x += 10) await finger("touchMove", x, 42);
    await finger("touchEnd");
    await expect.poll(async () => (await dayValues(page))[0]).toBe("höchstens 50,2 °C");
    expect((await day(page).boundingBox())!.height).toBe(height);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    // Nach oben: Die Seite schiebt sich, abgelesen wird nichts mehr.
    await finger("touchStart", 100, 60);
    for (let y = 50; y >= -100; y -= 10) await finger("touchMove", 100, y);
    await finger("touchEnd");
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(50);
    expect(await dayValues(page)).toEqual(summary);
  });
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
      if (values === BAD) {
        await remember([[3000, "notweg"], [900, "ausweich"], [600, "still"], [500, "unbekannt"], [400, "kabel"], [119, "kabel"], [49, "kabel"]], (hoursAgo) => 45 + 2 * hoursAgo,
          [[200, 160, "fehler"], [90, 88, "abgebrochen"]], [[120, 50, true, 121], [50, null, false, 52]]);
      }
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
