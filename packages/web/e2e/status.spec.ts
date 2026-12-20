import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { E2E_STATUS_LINK, E2E_STATUS_PORT, E2E_TOKEN } from "../playwright.config";

const STATUS_PAGE = `http://127.0.0.1:${E2E_STATUS_PORT}/`;

/** Stellt die Attrappe der Statusseite um. */
async function setStatus(request: APIRequestContext, state: { stufe?: string; text?: string; aus?: boolean }): Promise<void> {
  await request.post(`${STATUS_PAGE}stellen`, { data: state });
}

const line = (page: Page) => page.locator(".pi a");

/** Lädt die Statuszeile neu, als käme man von einer anderen App zurück. */
async function comeBack(page: Page): Promise<void> {
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
}

test.afterEach(async ({ request }) => setStatus(request, { stufe: "gruen", text: "Alles in Ordnung" }));

test("zeigt die Statuszeile in Grün, Orange und Rot", async ({ page, request }) => {
  const errors: string[] = [];
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(`/#token=${E2E_TOKEN}`);
  await expect(line(page)).toHaveText("Pi: Alles in Ordnung");
  await expect(line(page)).toHaveCSS("color", "rgb(21, 128, 61)");
  await expect(line(page)).toHaveAttribute("href", E2E_STATUS_LINK);

  await setStatus(request, { stufe: "orange", text: "Kabel gestört, läuft über WLAN" });
  await comeBack(page);
  await expect(line(page)).toHaveText("Pi: Kabel gestört, läuft über WLAN");
  await expect(line(page)).toHaveCSS("color", "rgb(180, 83, 9)");
  expect(errors).toEqual([]);

  // Rot von der Statusseite, obwohl HeyPi antwortet: Dann ist der Pi nicht weg, nur seine Meldung fehlt.
  await setStatus(request, { stufe: "rot", text: "Nicht erreichbar seit 17:05 Uhr" });
  await comeBack(page);
  await expect(line(page)).toHaveText("Pi: Läuft, aber die Statusmeldung fehlt");
  await expect(line(page)).toHaveClass("orange");

  // Antwortet HeyPi auch nicht mehr, gilt das Rot.
  await page.route("**/api/status", (route) => route.abort());
  await expect(line(page)).toHaveText("Pi: Nicht erreichbar seit 17:05 Uhr", { timeout: 10_000 });
  await expect(line(page)).toHaveCSS("color", "rgb(185, 28, 28)");
  await expect(page.locator(".now")).toHaveText("HeyPi ist gerade nicht erreichbar.");

  // Weder Pi noch Statusseite: Das Gerät ist vermutlich offline, Rot wäre geraten.
  await setStatus(request, { aus: true });
  await comeBack(page);
  await expect(line(page)).toHaveText("Pi: Status unbekannt");
  await expect(line(page)).toHaveClass("unbekannt");
  await expect(page.locator(".now")).toHaveText("HeyPi ist gerade nicht erreichbar. Bist du im Heimnetz oder im VPN?");
});

test("öffnet beim Anklicken die Statusseite, in jeder Farbe, und HeyPi bleibt offen", async ({ page, request }) => {
  const opens = async () => {
    const [statusPage] = await Promise.all([page.waitForEvent("popup"), line(page).click()]);
    expect(statusPage.url()).toBe(E2E_STATUS_LINK);
    await statusPage.close();
  };
  await page.goto(`/#token=${E2E_TOKEN}`);
  await expect(line(page)).toHaveClass("gruen");
  await opens();

  await setStatus(request, { stufe: "orange", text: "Kabel gestört, läuft über WLAN" });
  await comeBack(page);
  await expect(line(page)).toHaveClass("orange");
  await opens();

  // Rot gibt es nur, wenn auch HeyPi nicht antwortet.
  await page.route("**/api/status", (route) => route.abort());
  await setStatus(request, { stufe: "rot", text: "Nicht erreichbar seit 17:05 Uhr" });
  await comeBack(page);
  await expect(line(page)).toHaveClass("rot", { timeout: 10_000 });
  await opens();
  await expect(line(page)).toBeVisible();
});

test.describe("am iPhone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("ist als Link zu erkennen und lässt sich antippen", async ({ page }) => {
    await page.goto(`/#token=${E2E_TOKEN}`);
    await expect(line(page)).toHaveText("Pi: Alles in Ordnung");
    // Unterstrichen wie die anderen Links in HeyPi; ohne das war es nicht zu erkennen.
    await expect(line(page)).toHaveCSS("text-decoration-line", "underline");
    await expect(page.locator(".bottom .link").first()).toHaveCSS("text-decoration-line", "underline");
    const [statusPage] = await Promise.all([page.waitForEvent("popup"), line(page).tap()]);
    expect(statusPage.url()).toBe(E2E_STATUS_LINK);
  });
});

test("sagt es, wenn nur die Statusseite fehlt", async ({ page, request }) => {
  await setStatus(request, { aus: true });
  await page.goto(`/#token=${E2E_TOKEN}`);
  await expect(line(page)).toHaveText("Pi: Läuft, Statusseite antwortet nicht");
  await expect(line(page)).toHaveClass("orange");
});

test("fragt die Statusseite höchstens einmal je Minute", async ({ page }) => {
  let count = 0;
  page.on("request", (request) => void (request.url().startsWith(STATUS_PAGE) && count++));
  await page.goto(`/#token=${E2E_TOKEN}`);
  await expect(line(page)).toHaveText("Pi: Alles in Ordnung");
  await page.waitForTimeout(6_000);
  // Zwei beim Öffnen: gleich und noch einmal, sobald feststeht, dass der Pi da ist.
  expect(count).toBeLessThanOrEqual(2);
});

test("zeigt ohne eingetragene Statusseite keine Zeile", async ({ page }) => {
  await page.route("**/api/status", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), statusseite: null } });
  });
  await page.goto(`/#token=${E2E_TOKEN}`);
  await expect(page.locator(".version")).toBeVisible();
  await expect(line(page)).toHaveCount(0);
});

for (const width of [320, 360, 390]) {
  test(`bleibt bei ${width} px eine einzige Zeile`, async ({ page, request }) => {
    await setStatus(request, { stufe: "orange", text: "2 Dienste laufen nicht: Music Assistant, Kontakte-Server (+3)" });
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/#token=${E2E_TOKEN}`);
    await expect(line(page)).toContainText("2 Dienste");
    const { height, lineHeight } = await page.locator(".pi").evaluate((element) => ({
      height: element.getBoundingClientRect().height,
      lineHeight: parseFloat(getComputedStyle(element).lineHeight),
    }));
    expect(height).toBeLessThan(lineHeight * 1.6);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
}
