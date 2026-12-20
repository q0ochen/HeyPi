import { expect, test, type Page } from "@playwright/test";
import { E2E_MONITOR_TOKEN, E2E_TOKEN } from "../playwright.config";

// Dienstag, 8. Dezember 2026, 16:25 Uhr in Berlin: KW 50. Fernseher mit Full HD: 960 × 540 Pixel bei Faktor 2.
test.use({ timezoneId: "Europe/Berlin", viewport: { width: 960, height: 540 }, deviceScaleFactor: 2 });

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

async function open(page: Page): Promise<void> {
  await page.goto(`/konsole#token=${E2E_MONITOR_TOKEN}`);
  await expect(page.locator("body")).toHaveAttribute("data-fertig", "ja");
  await expect(konsole(page)).toContainText("Mathe 9a");
}

const konsole = (page: Page) => page.locator("#konsole");

test("zeigt die Woche als Text, unten das Wetter am Ort und den Stand, in der mitgelieferten Schrift", async ({ page, request }) => {
  const errors = collectErrors(page);
  const play = await request.post("/api/befehl", { headers: { Authorization: `Bearer ${E2E_TOKEN}` }, data: { text: "spiel Bohemian Rhapsody von Queen" } });
  expect(play.ok()).toBe(true);
  await open(page);
  await expect(page).toHaveURL(/\/konsole$/);
  const text = konsole(page);
  await expect(text).toContainText("KW 50 · 7.–13. Dezember 2026");
  await expect(text).toContainText("Di 8.12. 16:25");
  await expect(text).toContainText("─ 16:25 ─");
  // Zeit über dem Titel, der Titel umgebrochen.
  await expect(text).toContainText("08:00–09:30");
  // Unten das Wetter, nicht die Musik des Pi: in beiden Wohnungen dieselbe Art Zeile.
  await expect(text).toContainText("Sonneberg 4°, bedeckt · Warnung: Glätte · heute 2 bis 6°, Regen ab 16 Uhr · morgen −1 bis 3°, Schnee");
  await expect(text).not.toContainText("Bohemian");
  await expect(text).toContainText(/Stand \d\d:\d\d/);
  await expect(text).toHaveAttribute("data-ansicht", "woche");
  // 113 Zeichen füllen die Breite; die Zeilen passen in die Höhe.
  const box = await text.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThan(960 * 0.9);
  expect(box?.height ?? 999).toBeLessThanOrEqual(540);
  expect(await page.evaluate(() => document.fonts.check("bold 20px Konsole"))).toBe(true);
  // Die Farben kommen über das DOM, nicht über style-Attribute im HTML (die Sicherheitsregeln verbieten sie).
  expect(await page.locator("#konsole span[style*='background-color']").count()).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test("blättert mit ←/→, scrollt mit ↑/↓ und wechselt mit Zurück zur Liste ab heute", async ({ page }) => {
  await open(page);
  const text = konsole(page);
  await page.keyboard.press("ArrowRight");
  await expect(text).toContainText("KW 51 · 14.–20. Dezember 2026");
  await expect(text).toContainText("Mathe 9a · KW");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(text).toContainText("KW 49");

  // Zurück (am Rechner Esc): Liste, wieder in dieser Woche, ab heute.
  await page.keyboard.press("Escape");
  await expect(text).toHaveAttribute("data-ansicht", "liste");
  await expect(text).toContainText("KW 50 · 7.–13. Dezember 2026");
  await expect(text).toContainText("Di 8.12. · heute");
  await expect(text).toContainText("▲ noch");
  await expect(text).not.toContainText("Mo 7.12.");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(text).toContainText("Mo 7.12.");
  // Die Liste läuft in die nächste Woche weiter.
  const seen: boolean[] = [];
  for (let index = 0; index < 10; index++) {
    await page.keyboard.press("ArrowDown");
    seen.push((await text.textContent())?.includes("── KW 51 · 14.–20. Dezember 2026 ─") ?? false);
  }
  expect(seen).toContain(true);
  await expect(text).toContainText("So 20.12.");

  // Die App schickt „GoBack“: zurück zur Woche; die Wahl übersteht das Neuladen.
  await page.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "GoBack", bubbles: true })));
  await expect(text).toHaveAttribute("data-ansicht", "woche");
  await page.keyboard.press("Backspace");
  await expect(text).toHaveAttribute("data-ansicht", "liste");
  await page.reload();
  await expect(text).toHaveAttribute("data-ansicht", "liste");
});

test("OK kurz lädt neu, OK lang blendet den Kalender aus der Einstellung aus und wieder ein", async ({ page }) => {
  const fresh: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/kalender") && request.url().includes("neu=ja")) fresh.push(request.url());
  });
  await open(page);
  const text = konsole(page);
  await page.keyboard.press("Enter");
  await expect(text).toContainText(/Kalender neu geladen · Stand \d\d:\d\d/);
  expect(fresh).toHaveLength(1);

  // Lang: Enter gedrückt halten (die Fernbedienung wiederholt es), nach 600 ms gilt es.
  await page.keyboard.down("Enter");
  await page.clock.runFor(700);
  await page.keyboard.up("Enter");
  await expect(text).toContainText("Schule ausgeblendet – langes OK holt ihn zurück");
  await expect(text).toContainText("□ ohne Schule");
  await expect(text).not.toContainText("Mathe 9a");
  // Steht auch in einem sichtbaren Kalender: bleibt.
  await expect(text).toContainText("Teamsitzung");
  expect(fresh).toHaveLength(1);

  await page.reload();
  await expect(text).toContainText("□ ohne Schule");
  await expect(text).not.toContainText("Mathe 9a");
  await page.keyboard.down("Enter");
  await page.clock.runFor(700);
  await page.keyboard.up("Enter");
  await expect(text).toContainText("Schule wieder eingeblendet");
  await expect(text).toContainText("Mathe 9a");
  await expect(text).not.toContainText("□ ohne");
});

test("fragt Fassung, Kalender und Wetter nur im Takt ab und kehrt nach 10 Minuten zu heute zurück", async ({ page }) => {
  const counts = { gesund: 0, kalender: 0, wetter: 0, status: 0 };
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path === "/api/gesund") counts.gesund += 1;
    else if (path === "/api/kalender") counts.kalender += 1;
    else if (path === "/api/wetter") counts.wetter += 1;
    else if (path === "/api/status") counts.status += 1;
  });
  await open(page);
  await page.waitForTimeout(1_000);
  // Ohne Musik in der Zeile fragt die Konsole Music Assistant gar nicht.
  expect(counts).toEqual({ gesund: 1, kalender: 1, wetter: 1, status: 0 });
  await page.clock.runFor(60_000);
  await expect.poll(() => counts.gesund).toBe(2);
  await page.waitForTimeout(500);
  expect(counts).toEqual({ gesund: 2, kalender: 1, wetter: 1, status: 0 });

  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.clock.runFor(1_000);
  const text = konsole(page);
  await expect(text).toContainText("KW 52");
  // Erst blättern, dann laden: zwei Tasten, eine Abfrage.
  await expect.poll(() => counts.kalender).toBe(2);
  await page.clock.runFor(10 * 60_000);
  await expect(text).toContainText("KW 50 · 7.–13. Dezember 2026");
  expect(counts.gesund).toBeLessThanOrEqual(2 + 11);
  expect(counts.wetter).toBeLessThanOrEqual(1 + 2);
  expect(counts.status).toBe(0);
});

test("zeigt, warum das Wetter fehlt, und fragt dann nach 2 Minuten wieder", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/wetter", (route) => {
    calls += 1;
    const reason = "Kein Ort für die Adresse 192.168.178.175 – sudo heypi wetter";
    return route.fulfill({
      json: { ort: null, stand: null, jetzt: null, heute: null, morgen: null, warnungen: [], quelle: "Deutscher Wetterdienst (über Bright Sky)", fehler: reason },
    });
  });
  await open(page);
  await expect(konsole(page)).toContainText("Wetter: Kein Ort für die Adresse 192.168.178.175 – sudo heypi wetter");
  expect(calls).toBe(1);
  await page.clock.runFor(2 * 60_000);
  await expect.poll(() => calls).toBe(2);
});

test("bricht in der Liste lange Titel um, statt sie abzuschneiden", async ({ page }) => {
  const long = "Physik 10b: Versuche zum Ohmschen Gesetz mit Messwerten und Auswertung";
  await page.route(
    (url) => url.pathname === "/api/kalender",
    async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { termine: { titel: string }[] };
      for (const termin of body.termine) if (termin.titel.startsWith("Physik 10b")) termin.titel = long;
      await route.fulfill({ response, json: body });
    },
  );
  await open(page);
  const text = konsole(page);
  await page.keyboard.press("Escape");
  await expect(text).toHaveAttribute("data-ansicht", "liste");
  // Die Folgezeile beginnt unter dem Titel; nichts endet mit „…“.
  await expect(text).toContainText("13:15–14:45 Physik 10b: Versuche zum Ohmschen Gesetz");
  await expect(text).toContainText("mit Messwerten und Auswertung");
  await expect(text).not.toContainText("Gesetz mit…");
});

test("braucht einen Schlüssel und übernimmt einen nachgereichten Startlink", async ({ page }) => {
  await page.goto("/konsole");
  await expect(konsole(page)).toContainText("Kein Schlüssel: Startbefehl oder Link aus „sudo heypi konsole“ nehmen.");
  // So kommt der Link per adb an die schon laufende TV-App: nur der Teil hinter „#“ ändert sich.
  await page.evaluate((token) => {
    location.hash = `#token=${token}`;
  }, E2E_MONITOR_TOKEN);
  await expect(konsole(page)).toContainText("KW 50");
  await expect(konsole(page)).not.toContainText("Kein Schlüssel");
  expect(new URL(page.url()).hash).toBe("");
});
