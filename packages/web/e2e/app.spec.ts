import { expect, test, type Page } from "@playwright/test";
import { E2E_TOKEN } from "../playwright.config";

/** Sammelt Fehler der Seite, z. B. Verstöße gegen die Content-Security-Policy. */
function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

/** Ersetzt die Spracherkennung des Browsers: „hört“ die angegebenen Kandidaten. */
async function fakeRecognition(page: Page, candidates: readonly string[]): Promise<void> {
  await page.addInitScript((heard: readonly string[]) => {
    class FakeRecognition {
      lang = "";
      maxAlternatives = 1;
      interimResults = false;
      continuous = false;
      onresult: ((event: unknown) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        setTimeout(() => {
          const alternatives = heard.map((transcript) => ({ transcript }));
          this.onresult?.({ results: [alternatives] });
          this.onend?.();
        }, 50);
      }
      abort() {
        this.onend?.();
      }
    }
    Object.assign(window, { SpeechRecognition: FakeRecognition, webkitSpeechRecognition: FakeRecognition });
  }, candidates);
}

test("übernimmt den Schlüssel aus der Adresse und spielt auf Zuruf", async ({ page }) => {
  const errors = collectErrors(page);
  await fakeRecognition(page, ["Hey Pi Spielmusik von Queen", "Hey Pi spiel Musik von Queen"]);
  await page.goto(`/#token=${E2E_TOKEN}`);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator(".status")).toHaveText(/Lautstärke \d+ %/);

  await page.getByRole("button", { name: "Sprechen" }).click();
  await expect(page.locator(".answer.latest .reply")).toHaveText("Ich spiele Musik von Queen.");
  await expect(page.locator(".answer.latest .said")).toHaveText("„Hey Pi spiel Musik von Queen“");
  await expect(page.locator(".status")).toHaveText(/▶ Bohemian Rhapsody – Queen/);
  expect(errors).toEqual([]);
});

test("nimmt getippte Befehle und Schnellwahl an", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto(`/#token=${E2E_TOKEN}`);
  await page.getByRole("textbox", { name: "Befehl" }).fill("spiel Hallelujah von Leonard Cohen");
  await page.getByRole("button", { name: "Senden" }).click();
  await expect(page.locator(".answer.latest .reply")).toHaveText("Ich spiele Hallelujah von Leonard Cohen.");

  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(page.locator(".answer.latest .reply")).toHaveText("Pause.");
  await expect(page.locator(".status")).toHaveText(/^Pause: Hallelujah – Leonard Cohen/);
  await expect(page.locator(".log li")).toHaveCount(1);

  await page.getByRole("button", { name: "Lauter" }).click();
  await expect(page.locator(".answer.latest .reply")).toHaveText(/^Lautstärke \d+ Prozent\.$/);
  expect(errors).toEqual([]);
});

test("fragt nach dem Schlüssel und merkt ihn sich", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByLabel("Zugangsschlüssel")).toBeVisible();
  await page.getByLabel("Zugangsschlüssel").fill("falscher-schluessel-0000");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("alert")).toHaveText("Der Zugangsschlüssel stimmt nicht. Bitte gib ihn neu ein.");

  await page.getByLabel("Zugangsschlüssel").fill(E2E_TOKEN);
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("button", { name: "Sprechen" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Sprechen" })).toBeVisible();
});

test("zeigt ohne Spracherkennung den Weg übers Textfeld", async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { webkitSpeechRecognition: undefined, SpeechRecognition: undefined });
  });
  await page.goto(`/#token=${E2E_TOKEN}`);
  await expect(page.locator(".hint")).toHaveText("Tippe unten deinen Wunsch ein");
  await page.getByRole("button", { name: "Sprechen" }).click();
  await expect(page.getByRole("alert")).toContainText("Dieser Browser kann nicht zuhören.");
  await expect(page.getByRole("textbox", { name: "Befehl" })).toBeFocused();
});
