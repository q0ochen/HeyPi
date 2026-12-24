import { addDays, makeDay, wallClock, zonedToEpoch } from "@heypi/core";
import { expect, test, type Page } from "@playwright/test";
import { E2E_MONITOR_TOKEN, E2E_TOKEN } from "../playwright.config";

test.use({ timezoneId: "Europe/Berlin", viewport: { width: 390, height: 844 } });

const HOUR = 3_600_000;
const ZONE = "Europe/Berlin";

/** Ein Ende in zwei Wochen um 12:00 Berliner Zeit – so prüft der Pi (echte Uhr) es als Zukunft. */
function twoWeeksAhead(): { readonly date: string; readonly end: number } {
  const today = wallClock(Date.now(), ZONE);
  const date = addDays(makeDay(today.year, today.month, today.day), 14);
  const [year, month, day] = date.split("-").map(Number);
  return { date, end: zonedToEpoch({ year, month, day, hour: 12, minute: 0, second: 0 }, ZONE) };
}

async function hide(page: Page) {
  // Jeder Test beginnt ohne Countdown; Ausblenden geht auch ohne gestellten.
  const response = await page.request.put("/api/countdown", { headers: { authorization: `Bearer ${E2E_TOKEN}` }, data: { an: false } });
  expect(response.ok()).toBe(true);
}

// Alle Tests teilen sich einen Server: Kein Countdown bleibt für die nächsten Dateien stehen.
test.afterEach(async ({ page }) => hide(page));

test("stellt den Countdown unter „Timer“, zählt oben und klappt mit dem Pfeil zu", async ({ page }) => {
  await hide(page);
  const { date, end } = twoWeeksAhead();
  // Die Seite sieht genau zwei Wochen vor dem Ende (angehaltene Uhr); der Pi prüft mit seiner echten Uhr.
  await page.clock.install({ time: end - 336 * HOUR - 10_000 });
  await page.goto(`/#token=${E2E_TOKEN}`);
  await expect(page.locator(".version")).toBeVisible();
  await page.clock.pauseAt(end - 336 * HOUR);
  await expect(page.locator(".countdown")).toHaveCount(0);

  await page.getByRole("button", { name: "Timer" }).click();
  const form = page.getByRole("form", { name: "Countdown stellen" });
  await expect(form.getByLabel("Ende")).toHaveValue(date);
  await expect(form.getByLabel("Uhrzeit")).toHaveValue("12:00");
  await expect(form.getByRole("button", { name: "Ausblenden" })).toHaveCount(0);
  await form.getByRole("button", { name: "Einblenden" }).click();
  await expect(form).toBeHidden();

  const block = page.getByRole("region", { name: "Countdown" });
  await expect(block.locator(".countdown-caption")).toHaveText(/^Countdown bis (Mo|Di|Mi|Do|Fr|Sa|So) \d{1,2}\. \S+, 12:00$/);
  await expect(block.locator(".countdown-line")).toHaveText("14 Tage · 0 Std · 0 Min · 0 Sek");
  await expect(block.locator(".countdown-hours")).toHaveText("336 Stunden");
  await expect(page.locator(".answer.latest .said")).toHaveText("„Timer“");
  await expect(page.locator(".answer.latest .reply")).toHaveText(/^Countdown eingeblendet\. Noch \d{3} Stunden, also 1\d Tage/);
  // Der Countdown steht über dem Lied.
  const [countdownBox, nowBox] = [await block.boundingBox(), await page.locator(".now").boundingBox()];
  expect(countdownBox!.y).toBeLessThan(nowBox!.y);

  await page.clock.runFor(1_010);
  await expect(block.locator(".countdown-line")).toHaveText("13 Tage · 23 Std · 59 Min · 59 Sek");
  await expect(block.locator(".countdown-hours")).toHaveText("335 Stunden");

  // Der Pfeil klappt zu; das bleibt nach dem Neuladen so (gemerkt im Browser).
  const head = block.getByRole("button", { name: /^Countdown bis/ });
  await expect(head).toHaveAttribute("aria-expanded", "true");
  await head.click();
  await expect(head).toHaveAttribute("aria-expanded", "false");
  await expect(block.locator(".countdown-hours")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("button", { name: /^Countdown bis/ })).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: /^Countdown bis/ }).click();
  await expect(page.locator(".countdown-hours")).toHaveText(/^33\d Stunden$/);

  // Am Ende steht „Abgelaufen“.
  await page.clock.fastForward(337 * HOUR);
  await expect(page.locator(".countdown-hours")).toHaveText("Abgelaufen");
  await expect(page.locator(".countdown-line")).toHaveText("0 Tage · 0 Std · 0 Min · 0 Sek");
});

test("blendet unter „Timer“ aus, nimmt einen Titel und prüft das Ende", async ({ page }) => {
  await hide(page);
  await page.goto(`/#token=${E2E_TOKEN}`);
  await page.getByRole("button", { name: "Timer" }).click();
  const form = page.getByRole("form", { name: "Countdown stellen" });
  await form.getByLabel("Ende").fill("2020-01-01");
  await form.getByRole("button", { name: "Einblenden" }).click();
  await expect(form.getByRole("alert")).toHaveText("Das Ende liegt schon in der Vergangenheit.");
  await form.getByLabel("Ende").fill(twoWeeksAhead().date);
  await expect(form.getByRole("alert")).toHaveCount(0);
  await form.getByLabel("Titel (optional)").fill("Ferien");
  await form.getByRole("button", { name: "Einblenden" }).click();
  await expect(page.locator(".countdown-caption")).toHaveText(/^Ferien · bis /);

  await page.getByRole("button", { name: "Timer" }).click();
  await expect(form.getByLabel("Titel (optional)")).toHaveValue("Ferien");
  await form.getByRole("button", { name: "Ausblenden" }).click();
  await expect(page.locator(".countdown")).toHaveCount(0);
  await expect(page.locator(".answer.latest .reply")).toHaveText("Countdown ausgeblendet.");

  // Per Sprache wieder ein: der gespeicherte kommt zurück.
  await page.getByRole("textbox", { name: "Befehl" }).fill("Countdown an");
  await page.keyboard.press("Enter");
  await expect(page.locator(".answer.latest .reply")).toHaveText(/^Countdown eingeblendet\. Countdown „Ferien“: noch/);
  await expect(page.locator(".countdown-caption")).toHaveText(/^Ferien · bis /);
});

test("zeigt den Countdown auch ohne Verbindung zum Pi", async ({ page }) => {
  await hide(page);
  const { end } = twoWeeksAhead();
  await page.request.put("/api/countdown", { headers: { authorization: `Bearer ${E2E_TOKEN}` }, data: { an: true, ende: new Date(end).toISOString() } });
  await page.goto(`/#token=${E2E_TOKEN}`);
  await expect(page.locator(".countdown-hours")).toHaveText(/^\d+ Stunden$/);
  // Unterwegs ohne VPN: Der Pi antwortet nicht, der Countdown kommt aus dem Browser.
  await page.route("**/api/**", (route) => route.abort());
  await page.reload();
  await expect(page.locator(".now")).toContainText("nicht erreichbar");
  await expect(page.locator(".countdown-hours")).toHaveText(/^\d+ Stunden$/);
});

test("lässt den Monitor-Schlüssel den Countdown nicht stellen", async ({ page }) => {
  const response = await page.request.put("/api/countdown", { headers: { authorization: `Bearer ${E2E_MONITOR_TOKEN}` }, data: { an: false } });
  expect(response.status()).toBe(403);
});

for (const width of [320, 360]) {
  test(`hält den Countdown bei ${width} px in seinen Zeilen`, async ({ page }) => {
    await hide(page);
    await page.setViewportSize({ width, height: 800 });
    const { end } = twoWeeksAhead();
    await page.request.put("/api/countdown", {
      headers: { authorization: `Bearer ${E2E_TOKEN}` },
      data: { an: true, ende: new Date(end).toISOString(), titel: "Weihnachtsferien" },
    });
    const shown = end - ((13 * 24 + 23) * HOUR + 59 * 60_000 + 59_000);
    await page.clock.install({ time: shown - 10_000 });
    await page.goto(`/#token=${E2E_TOKEN}`);
    // Erst anhalten, wenn der Countdown da ist (wie oben mit „.version“): Sprang die Uhr vorher, kam der Stand vom Pi manchmal nie an.
    await expect(page.locator(".countdown-line")).toBeVisible();
    await page.clock.pauseAt(shown);
    // Breite Schrift wie auf den GitHub-Rechnern (DejaVu Sans), damit auch hier auffällt, was dort umbricht.
    await page.evaluate(() => document.documentElement.style.setProperty("font-family", '"DejaVu Sans", sans-serif'));
    // Die längste Zeile: alle Zahlen zweistellig.
    await expect(page.locator(".countdown-line")).toHaveText("13 Tage · 23 Std · 59 Min · 59 Sek");
    const { height, lineHeight } = await page.locator(".countdown-line").evaluate((element) => ({
      height: element.getBoundingClientRect().height,
      lineHeight: parseFloat(getComputedStyle(element).lineHeight),
    }));
    expect(height).toBeLessThan(lineHeight * 1.6);
    // „Stunden“ steht neben der großen Zahl, nicht darunter.
    const sameLine = await page.locator(".countdown-hours").evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element.lastChild as Node);
      return range.getBoundingClientRect().top < (element.querySelector("strong") as HTMLElement).getBoundingClientRect().bottom;
    });
    expect(sameLine).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
}
