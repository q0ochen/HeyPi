import { expect, test, type Page } from "@playwright/test";
import { E2E_MONITOR_TOKEN, E2E_TOKEN } from "../playwright.config";

// Dienstag, 8. Dezember 2026, 16:25 Uhr in Berlin: KW 50.
test.use({ timezoneId: "Europe/Berlin", viewport: { width: 1600, height: 900 } });

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-08T16:25:00+01:00") });
});

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

const CURRENT = "KW 50 · 7.–13. Dezember 2026";

test("zeigt die Woche mit Terminen, Uhr und laufender Musik", async ({ page, request }) => {
  const errors = collectErrors(page);
  const play = await request.post("/api/befehl", {
    headers: { Authorization: `Bearer ${E2E_TOKEN}` },
    data: { text: "spiel Bohemian Rhapsody von Queen" },
  });
  expect(play.ok()).toBe(true);

  await page.goto(`/monitor#token=${E2E_MONITOR_TOKEN}`);
  await expect(page).toHaveURL(/\/monitor$/);
  await expect(page.locator(".kopf h1")).toHaveText(CURRENT);
  await expect(page.locator(".uhr")).toHaveText("16:25");
  await expect(page.locator(".tag.heute")).toHaveText("Di 8.12.");
  await expect(page.locator(".termin", { hasText: "Mathe 9a · KW 50" })).toBeVisible();
  await expect(page.locator(".termin", { hasText: "Teamsitzung · KW 50" })).toBeVisible();
  await expect(page.locator(".termin.abgesagt")).toContainText("Elternabend · KW 50");
  await expect(page.locator(".jetzt")).toHaveCount(1);
  await expect(page.locator(".musik")).toHaveText("Läuft gerade: Bohemian Rhapsody – Queen");
  expect(errors).toEqual([]);
});

test("fragt Status und Kalender nur im Takt ab, nicht ununterbrochen", async ({ page }) => {
  // Bis 0.2.3 startete jede Antwort die nächste Status-Abfrage sofort: 1316 Anfragen in 3 Sekunden.
  const counts = { status: 0, kalender: 0 };
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path === "/api/status") counts.status += 1;
    else if (path === "/api/kalender") counts.kalender += 1;
  });
  await page.goto(`/monitor#token=${E2E_MONITOR_TOKEN}`);
  await expect(page.locator(".termin").first()).toBeVisible();
  await page.waitForTimeout(2_000);
  expect(counts).toEqual({ status: 1, kalender: 1 });

  // Nach 15 Sekunden genau eine weitere Status-Abfrage, der Kalender erst nach 5 Minuten.
  await page.clock.runFor(15_000);
  await expect.poll(() => counts.status).toBe(2);
  await page.waitForTimeout(1_000);
  expect(counts).toEqual({ status: 2, kalender: 1 });
  await page.clock.runFor(5 * 60_000);
  await expect.poll(() => counts.kalender).toBe(2);
  await page.waitForTimeout(1_000);
  expect(counts.kalender).toBe(2);
  expect(counts.status).toBeLessThanOrEqual(2 + 20);
});

test("blättert mit Tasten und Rändern und kehrt nach 10 Minuten zurück", async ({ page }) => {
  await page.goto(`/monitor#token=${E2E_MONITOR_TOKEN}`);
  const title = page.locator(".kopf h1");
  await expect(title).toHaveText(CURRENT);

  await page.keyboard.press("ArrowRight");
  await expect(title).toHaveText("KW 51 · 14.–20. Dezember 2026 · nächste Woche");
  await expect(page.locator(".termin", { hasText: "Mathe 9a · KW 51" })).toBeVisible();
  await page.keyboard.press("j");
  await expect(title).toContainText("KW 52 · 21.–27. Dezember 2026 · in 2 Wochen");
  await page.keyboard.press("t");
  await expect(title).toHaveText(CURRENT);

  await page.mouse.click(10, 450);
  await expect(title).toHaveText("KW 49 · 30. November – 6. Dezember 2026 · letzte Woche");
  await page.mouse.click(1590, 450);
  await expect(title).toHaveText(CURRENT);

  await page.keyboard.press("PageDown");
  await expect(title).toContainText("KW 51");
  await page.clock.fastForward("10:01");
  await expect(title).toHaveText(CURRENT);
});

test("blendet den Mauszeiger nach drei Sekunden aus", async ({ page }) => {
  await page.goto(`/monitor#token=${E2E_MONITOR_TOKEN}`);
  const monitor = page.locator("main.monitor");
  await expect(monitor).toHaveClass(/ohne-zeiger/);
  await page.mouse.move(800, 400);
  await expect(monitor).toHaveClass(/(^| )zeiger( |$)/);
  await page.clock.fastForward(3_100);
  await expect(monitor).toHaveClass(/ohne-zeiger/);
});

test("klappt ganztägige Termine erst auf Wunsch auf", async ({ page }) => {
  await page.goto(`/monitor#token=${E2E_MONITOR_TOKEN}`);
  const closed = page.locator(".ganztags-zu");
  const bars = page.locator(".balken");
  await expect(closed).toHaveText("▸ 1 ganztägiger Termin");
  await expect(bars).toHaveCount(0);
  await closed.click();
  await expect(bars).toHaveText("Klassenfahrt · KW 50");
  await page.getByRole("button", { name: "Ganztägige Termine ausblenden" }).click();
  await expect(bars).toHaveCount(0);
  await page.keyboard.press("g");
  await expect(bars).toHaveCount(1);
  // Nach 10 Minuten ohne Eingabe wieder zu.
  await page.clock.fastForward("10:01");
  await expect(bars).toHaveCount(0);
  await expect(closed).toBeVisible();
});

test("zeigt acht Stunden, die Uhrzeit bestimmt das Fenster, scrollen geht", async ({ page }) => {
  await page.goto(`/monitor#token=${E2E_MONITOR_TOKEN}`);
  const area = page.locator(".verlauf");
  await expect(page.locator(".termin").first()).toBeAttached();
  // Ganzer Tag (24 Stunden), davon 8 sichtbar.
  expect(await area.evaluate((element) => element.scrollHeight / element.clientHeight)).toBeCloseTo(3, 1);
  const topHour = () => area.evaluate((element) => (element.scrollTop / element.scrollHeight) * 24);
  // 16:25 Uhr: oben 14:25 Uhr – 2 Stunden zurück, 6 voraus; die Jetzt-Linie steht bei einem Viertel.
  await expect.poll(topHour).toBeCloseTo(14 + 25 / 60, 1);
  const box = await area.boundingBox();
  const now = await page.locator(".jetzt").boundingBox();
  expect(box).not.toBeNull();
  expect(now).not.toBeNull();
  if (box !== null && now !== null) expect((now.y - box.y) / box.height).toBeCloseTo(0.25, 1);

  await page.keyboard.press("ArrowUp");
  await expect.poll(topHour).toBeCloseTo(13 + 25 / 60, 1);
  await page.mouse.move(800, 500);
  await page.mouse.wheel(0, 400);
  await expect.poll(topHour).not.toBeCloseTo(13 + 25 / 60, 1);
  // Nach 10 Minuten ohne Eingabe wieder nach der Uhrzeit (jetzt 16:35 Uhr).
  await page.clock.fastForward("10:01");
  await expect.poll(topHour).toBeCloseTo(14 + 35 / 60, 1);
});

test("blendet Kalender über die Legende aus und merkt sich das", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto(`/monitor#token=${E2E_MONITOR_TOKEN}`);
  await page.keyboard.press("g");
  const legend = page.getByRole("group", { name: "Kalender ein- und ausblenden" });
  const own = legend.getByRole("button", { name: "Florian", exact: true });
  const school = legend.getByRole("button", { name: "Schule", exact: true });
  const showAll = legend.getByRole("button", { name: "Alle zeigen" });
  const team = page.locator(".termin", { hasText: "Teamsitzung · KW 50" });
  await expect(own).toHaveAttribute("aria-pressed", "true");
  await expect(showAll).toHaveCount(0);
  await expect(team).toHaveCSS("background-color", "rgb(59, 91, 219)");
  await expect(team).toHaveCSS("color", "rgb(255, 255, 255)");

  // Schule aus: Unterricht und Klassenfahrt verschwinden, die Teamsitzung bleibt.
  await school.click();
  await expect(school).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".termin", { hasText: "Mathe 9a" })).toHaveCount(0);
  await expect(page.locator(".balken")).toHaveCount(0);
  await expect(team).toBeVisible();

  // Florian aus, Schule wieder an: Die Teamsitzung steht auch im Kalender Schule und bleibt – in dessen Farbe.
  await own.click();
  await school.click();
  await expect(page.locator(".termin", { hasText: "Training" })).toHaveCount(0);
  await expect(page.locator(".termin", { hasText: "Mathe 9a · KW 50" })).toBeVisible();
  // Schule hat eine eigene, helle Farbe (HEYPI_KALENDER_FARBEN): Die Schrift wird dunkel.
  await expect(team).toHaveCSS("background-color", "rgb(250, 209, 101)");
  await expect(team).toHaveCSS("color", "rgb(31, 31, 31)");

  // Beide aus; die Auswahl übersteht das Neuladen.
  await school.click();
  await expect(page.locator(".leer")).toHaveText("Alle Kalender sind ausgeblendet.");
  await page.reload();
  await expect(page.locator(".leer")).toHaveText("Alle Kalender sind ausgeblendet.");
  await expect(own).toHaveAttribute("aria-pressed", "false");

  await showAll.click();
  await expect(team).toHaveCSS("background-color", "rgb(59, 91, 219)");
  await expect(page.locator(".termin", { hasText: "Mathe 9a · KW 50" })).toBeVisible();
  await expect(showAll).toHaveCount(0);
  await expect(page.locator(".leer")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("schließt das Fenster über den Knopf oben rechts", async ({ page }) => {
  await page.addInitScript(() => {
    window.close = () => {
      document.documentElement.dataset.geschlossen = "ja";
    };
  });
  await page.goto(`/monitor#token=${E2E_MONITOR_TOKEN}`);
  await page.getByRole("button", { name: "Monitor schließen" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-geschlossen", "ja");
  await expect(page.locator(".kopf h1")).toHaveText(CURRENT);
  // Bleibt das Fenster offen (normales Browserfenster), kommt ein Hinweis.
  await page.clock.fastForward(600);
  await expect(page.locator(".musik")).toHaveText("Schließen geht hier nicht – Alt+F4 schließt das Fenster.");
});

test("zeigt alle Angaben eines Termins nach einem Klick", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto(`/monitor#token=${E2E_MONITOR_TOKEN}`);
  await page.locator(".termin", { hasText: "Elternabend · KW 50" }).click();
  const details = page.getByRole("dialog");
  await expect(details.locator("h2")).toHaveText("Elternabend · KW 50");
  for (const text of [
    "Donnerstag, 10. Dezember 2026 · 18:00–19:30 Uhr",
    "Aula",
    "Abgelehnt · Teil einer Serie",
    "https://example.org/elternabend",
    "Schulleitung",
    "Florian – abgesagt",
    "Frau Müller – zugesagt",
    "• Wahl der Elternsprecher",
  ]) {
    await expect(details).toContainText(text);
  }
  // Solange die Details offen sind, blättern die Tasten nicht; Escape schließt.
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".kopf h1")).toHaveText(CURRENT);
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);
  // Klick daneben schließt ebenfalls – und blättert nicht, auch am Rand.
  await page.locator(".termin", { hasText: "Teamsitzung · KW 50" }).click();
  await expect(details.locator("h2")).toHaveText("Teamsitzung · KW 50");
  await expect(details).toContainText("Montag, 7. Dezember 2026 · 9:00–10:00 Uhr");
  await page.mouse.click(10, 450);
  await expect(details).toHaveCount(0);
  await expect(page.locator(".kopf h1")).toHaveText(CURRENT);
  expect(errors).toEqual([]);
});

test("lädt den Kalender auf Knopfdruck oder mit der Taste r neu", async ({ page }) => {
  const fresh: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/kalender") && request.url().includes("neu=ja")) fresh.push(request.url());
  });
  await page.goto(`/monitor#token=${E2E_MONITOR_TOKEN}`);
  await page.getByRole("button", { name: "↻ Aktualisieren" }).click();
  await expect(page.locator(".musik")).toContainText("Kalender aktualisiert");
  await page.keyboard.press("r");
  await expect.poll(() => fresh.length).toBe(2);
});

test("braucht einen Schlüssel", async ({ page }) => {
  await page.goto("/monitor");
  await expect(page.getByText("Diesem Bildschirm fehlt der Schlüssel.")).toBeVisible();
});

test("steuert die Musik: Pause, Weiter, Nächstes und Musikwunsch", async ({ page, request }) => {
  const errors = collectErrors(page);
  await request.post("/api/befehl", { headers: { Authorization: `Bearer ${E2E_TOKEN}` }, data: { text: "spiel Bohemian Rhapsody" } });
  await page.goto(`/monitor#token=${E2E_MONITOR_TOKEN}`);
  const music = page.locator(".musik");
  const title = page.locator(".kopf h1");
  await expect(music).toHaveText("Läuft gerade: Bohemian Rhapsody – Queen");

  await page.getByRole("button", { name: "Pause" }).click();
  await expect(music).toHaveText("Pause.");
  await expect(page.getByRole("button", { name: "Weiter" })).toBeVisible();
  await page.clock.fastForward(8_100);
  await expect(music).toHaveText("Pausiert: Bohemian Rhapsody – Queen");

  // Leertaste: Pause/Weiter; im Textfeld blättern Buchstaben nicht.
  await page.keyboard.press(" ");
  await expect(music).toHaveText("Weiter geht's.");
  const wish = page.getByRole("textbox", { name: "Musikwunsch" });
  await wish.click();
  await page.keyboard.type("Norah Jones");
  await expect(title).toHaveText(CURRENT);
  await page.keyboard.press("Enter");
  await expect(music).toHaveText("Ich spiele Musik von Norah Jones.");
  await expect(wish).toHaveValue("");

  await page.getByRole("button", { name: "Nächstes" }).click();
  await expect(music).toHaveText("Nächstes Lied.");

  // Enter außerhalb des Feldes springt hinein.
  await page.keyboard.press("Enter");
  await expect(wish).toBeFocused();
  await page.keyboard.type("Pause");
  await page.keyboard.press("Enter");
  await expect(music).toHaveText("Pause.");
  expect(errors).toEqual([]);
});
