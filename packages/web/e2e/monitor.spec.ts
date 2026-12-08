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
  await expect(page.locator(".balken")).toHaveText("Klassenfahrt · KW 50");
  await expect(page.locator(".jetzt")).toHaveCount(1);
  await expect(page.locator(".musik")).toHaveText("Läuft gerade: Bohemian Rhapsody – Queen");
  expect(errors).toEqual([]);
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
