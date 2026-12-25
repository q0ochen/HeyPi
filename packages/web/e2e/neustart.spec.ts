import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { answers } from "@heypi/core";
import { expect, test, type Page } from "@playwright/test";
import { E2E_POWERLINE_FILE, E2E_POWERLINE_STATE, E2E_REBOOT_FILE, E2E_TOKEN } from "../playwright.config";

/** Fehler der Seite; abgebrochene Anfragen gehören hier dazu (der Pi ist absichtlich kurz weg). */
function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("net::ERR_")) errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

/** Hier spielt der Test den Dienst heypi-powerline am Pi: Er holt den Vermerk ab und schreibt, wie es läuft. */
function pickUp(): number {
  const asked = Date.parse(readFileSync(E2E_POWERLINE_FILE, "utf8").trim());
  rmSync(E2E_POWERLINE_FILE);
  return asked;
}

function writeState(state: Record<string, unknown>): void {
  writeFileSync(E2E_POWERLINE_STATE, JSON.stringify(state));
}

function clean(): void {
  for (const file of [E2E_REBOOT_FILE, E2E_POWERLINE_FILE, E2E_POWERLINE_STATE]) rmSync(file, { force: true });
}

test.beforeEach(clean);
test.afterAll(clean);

const footerRestart = (page: Page) => page.getByRole("button", { name: "Neustart", exact: true });
const panelOf = (page: Page) => page.getByRole("group", { name: "Neustart" });
const reply = (page: Page) => page.locator(".answer.latest .reply");

test("startet nichts, solange man nur aufklappt, und den Pi erst nach der Auswahl", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto(`/#token=${E2E_TOKEN}`);
  await footerRestart(page).click();
  const panel = panelOf(page);
  await expect(panel).toContainText("Was soll neu starten?");
  await expect(panel).toContainText("Die Musik hört auf, und HeyPi ist etwa eine Minute weg.");
  await expect(panel).toContainText("Der Adapter am Pi: etwa 10 Sekunden kein Netz, so lange ist HeyPi weg.");
  await expect(footerRestart(page)).toHaveAttribute("aria-expanded", "true");
  await panel.getByRole("button", { name: "Abbrechen" }).click();
  await expect(panel).toHaveCount(0);
  // Noch einmal auf „Neustart“ klappt ebenfalls zu.
  await footerRestart(page).click();
  await footerRestart(page).click();
  await expect(panel).toHaveCount(0);
  expect(existsSync(E2E_REBOOT_FILE)).toBe(false);
  expect(existsSync(E2E_POWERLINE_FILE)).toBe(false);

  // Mit eingetragenem Adapter ersetzt „Powerline und Pi“ den Knopf „Pi neu starten“.
  await footerRestart(page).click();
  await expect(panel.getByRole("button")).toHaveText(["Nur Powerline", "Powerline und Pi", "Abbrechen"]);
  await expect(panel).toContainText("Erst der Adapter, gleich danach der Pi. Die Musik hört auf, und HeyPi ist etwa eine Minute weg.");
  await panel.getByRole("button", { name: "Powerline und Pi" }).click();
  await expect(page.locator(".answer.latest .said")).toHaveText("„Powerline und Pi neu starten“");
  await expect(reply(page)).toHaveText(answers.rebootingWithPowerline);
  await expect(page.locator(".now")).toHaveText("Powerline und Pi starten neu …");
  await expect(panel).toHaveCount(0);
  // Den Adapter startet heypi-neustart.service gleich mit; HeyPi legt nur den Vermerk für den Pi an.
  expect(existsSync(E2E_REBOOT_FILE)).toBe(true);
  expect(existsSync(E2E_POWERLINE_FILE)).toBe(false);
  expect(errors).toEqual([]);
});

test("startet den Powerline-Adapter neu, zeigt währenddessen „startet neu“ und danach, ob es geklappt hat", async ({ page }) => {
  const errors = collectErrors(page);
  await page.clock.install();
  await page.goto(`/#token=${E2E_TOKEN}`);
  await expect(page.locator(".version")).toBeVisible();
  await footerRestart(page).click();
  await panelOf(page).getByRole("button", { name: "Nur Powerline" }).click();
  await expect(panelOf(page)).toHaveCount(0);
  await expect(page.locator(".answer.latest .said")).toHaveText("„Powerline neu starten“");
  await expect(reply(page)).toHaveText(answers.powerlineRestarting);
  await expect(page.locator(".now")).toHaveText("Powerline startet neu …");
  expect(existsSync(E2E_POWERLINE_FILE)).toBe(true);

  // Der Dienst holt den Vermerk; der Adapter startet neu, HeyPi antwortet ein paar Sekunden nicht.
  const asked = pickUp();
  const beginn = new Date(asked + 300).toISOString();
  writeState({ zustand: "laeuft", schritt: "wartet", beginn, weg: "kabel" });
  let refused = 0;
  await page.route("**/api/status", (route) => {
    refused += 1;
    return route.abort("connectionrefused");
  });
  await page.clock.runFor(5_000);
  await expect.poll(() => refused).toBeGreaterThan(0);
  await page.clock.runFor(5_000);
  await expect(page.locator(".now")).toHaveText("Powerline startet neu …");
  await expect(page.locator(".now")).not.toContainText("nicht erreichbar");

  // Wieder da.
  await page.unroute("**/api/status");
  writeState({ zustand: "geklappt", beginn, ende: new Date(asked + 11_000).toISOString(), weg: "kabel", dauer: 8, kabel: true });
  await page.clock.runFor(5_000);
  await expect(reply(page)).toHaveText("Geklappt: Der Powerline-Adapter war nach 8 Sekunden wieder da.");
  await expect(page.locator(".answer.latest")).not.toHaveClass(/not-understood/);
  await expect(page.locator(".answer.latest .said")).toHaveText("„Powerline neu starten“");
  // Derselbe Eintrag, kein zweiter darunter.
  await expect(page.locator(".log li")).toHaveCount(0);
  await expect(page.locator(".now")).not.toHaveText("Powerline startet neu …");

  // Unter dem Knopf steht jetzt, wie es ausging.
  await footerRestart(page).click();
  await expect(panelOf(page)).toContainText(/Zuletzt (heute|gestern), \d\d:\d\d Uhr: nach 8 Sekunden wieder da/);
  expect(errors).toEqual([]);
});

test("sagt, wenn der Adapter nicht antwortet, und nimmt kein altes Ergebnis für ein neues", async ({ page }) => {
  const errors = collectErrors(page);
  // Vom letzten Mal: geklappt, gut 2 s vor dem neuen Wunsch. Das darf nicht als sein Ausgang durchgehen. Älter als der
  // Wunsch im Test davor darf es nicht sein: Nach einem Wunsch wartet der Server auf einen neueren Lauf (dieselbe Lücke wie
  // auf dem Pi zwischen Abholen und Schreiben), und der Knopf bliebe aus.
  writeState({ zustand: "geklappt", beginn: new Date().toISOString(), dauer: 8 });
  await new Promise((resolve) => setTimeout(resolve, 2_500));
  await page.clock.install();
  await page.goto(`/#token=${E2E_TOKEN}`);
  await footerRestart(page).click();
  await panelOf(page).getByRole("button", { name: "Nur Powerline" }).click();
  await expect(reply(page)).toHaveText(answers.powerlineRestarting);
  const asked = pickUp();
  await page.clock.runFor(5_000);
  await expect(page.locator(".now")).toHaveText("Powerline startet neu …");
  await expect(reply(page)).toHaveText(answers.powerlineRestarting);

  writeState({ zustand: "keine-antwort", beginn: new Date(asked + 200).toISOString(), ende: new Date(asked + 8_000).toISOString() });
  await page.clock.runFor(5_000);
  await expect(reply(page)).toContainText("Der Powerline-Adapter antwortet nicht, darum habe ich nichts geschickt.");
  await expect(page.locator(".answer.latest")).toHaveClass(/not-understood/);
  await expect(page.locator(".now")).not.toHaveText("Powerline startet neu …");
  await footerRestart(page).click();
  await expect(panelOf(page)).toContainText("Adapter antwortete nicht");
  expect(errors).toEqual([]);
});

test("zeigt einen Neustart, den ein anderes Gerät angestoßen hat, und lässt keinen zweiten zu", async ({ page }) => {
  const errors = collectErrors(page);
  writeState({ zustand: "laeuft", schritt: "startet", beginn: new Date().toISOString(), weg: "wlan" });
  await page.goto(`/#token=${E2E_TOKEN}`);
  await expect(page.locator(".now")).toHaveText("Powerline startet neu …");
  // Antwortet der Pi dabei, bleibt seine Lautstärke stehen.
  await expect(page.locator(".volume")).toHaveText(/^Lautstärke \d+ %$/);
  await footerRestart(page).click();
  await expect(panelOf(page).getByRole("button", { name: "Nur Powerline" })).toBeDisabled();
  await expect(panelOf(page)).toContainText("Der Adapter startet gerade neu.");
  // Auch am Knopf vorbei nimmt der Pi keinen zweiten an.
  const response = await page.request.post("/api/powerline", { headers: { Authorization: `Bearer ${E2E_TOKEN}` } });
  expect(response.status()).toBe(409);
  expect((await response.json()).antwort).toBe(answers.powerlineBusy);
  expect(existsSync(E2E_POWERLINE_FILE)).toBe(false);
  expect(errors).toEqual([]);
});

test("bietet ohne Adresse des Adapters nur den Pi an", async ({ page }) => {
  const errors = collectErrors(page);
  await page.route("**/api/status", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as Record<string, unknown>;
    await route.fulfill({ response, json: { ...body, neustart: { pi: true, powerline: null } } });
  });
  await page.goto(`/#token=${E2E_TOKEN}`);
  await expect(page.locator(".version")).toBeVisible();
  await footerRestart(page).click();
  await expect(panelOf(page).getByRole("button")).toHaveText(["Pi neu starten", "Abbrechen"]);
  await expect(panelOf(page)).toContainText("Die Musik hört auf, und HeyPi ist etwa eine Minute weg.");
  await expect(panelOf(page)).not.toContainText("Adapter");
  expect(errors).toEqual([]);
});
