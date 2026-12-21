import { existsSync, rmSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { E2E_REBOOT_FILE, E2E_TOKEN } from "../playwright.config";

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
  await expect(page.locator(".volume")).toHaveText(/^Lautstärke \d+ %$/);

  await page.getByRole("button", { name: "Sprechen" }).click();
  await expect(page.locator(".answer.latest .reply")).toHaveText("Ich spiele Musik von Queen.");
  await expect(page.locator(".answer.latest .said")).toHaveText("„Hey Pi spiel Musik von Queen“");
  await expect(page.locator(".now .lead")).toHaveText("▶");
  await expect(page.locator(".now .title")).toHaveText("Bohemian Rhapsody – Queen");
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
  await expect(page.locator(".now .lead")).toHaveText("Pause:");
  await expect(page.locator(".now .title")).toHaveText("Hallelujah – Leonard Cohen");
  await expect(page.locator(".log li")).toHaveCount(1);

  await page.getByRole("button", { name: "Lauter" }).click();
  await expect(page.locator(".answer.latest .reply")).toHaveText(/^Lautstärke \d+ Prozent\.$/);
  expect(errors).toEqual([]);
});

test("lässt einem langsamen Befehl Zeit, solange der Pi da ist", async ({ page }) => {
  let probes = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/gesund")) probes += 1;
  });
  // Länger, als die App bei einem stummen Pi warten würde (2 s und 5 s für die Nachfrage).
  await page.route("**/api/befehl", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 9_000));
    await route.continue();
  });
  await page.goto(`/#token=${E2E_TOKEN}`);
  await page.getByRole("textbox", { name: "Befehl" }).fill("spiel Hallelujah von Leonard Cohen");
  await page.getByRole("button", { name: "Senden" }).click();
  await expect(page.locator(".answer.latest .reply")).toHaveText("Ich spiele Hallelujah von Leonard Cohen.", { timeout: 12_000 });
  // Alle 2 s einmal nachgesehen und trotzdem weiter gewartet.
  expect(probes).toBeGreaterThanOrEqual(3);
});

test("schaltet mit den Symbolknöpfen Pause, Wiederholen, endlos und Zufall", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto(`/#token=${E2E_TOKEN}`);
  const reply = page.locator(".answer.latest .reply");
  await page.getByRole("textbox", { name: "Befehl" }).fill("spiel das Album Come Away with Me");
  await page.keyboard.press("Enter");
  await expect(reply).toHaveText("Ich spiele das Album Come Away with Me (Remastered) von Norah Jones.");

  // Pause und Weiter teilen sich einen Knopf.
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(reply).toHaveText("Pause.");
  await page.getByRole("button", { name: "Weiter", exact: true }).click();
  await expect(reply).toHaveText("Weiter geht's.");
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toHaveAttribute("title", "Pause");

  // Der Wiederholen-Knopf schaltet reihum: aus → Lied → endlos → aus.
  const repeat = page.getByRole("button", { name: /^Wiederholen/ });
  const shuffle = page.getByRole("button", { name: "Zufallswiedergabe" });
  await expect(repeat).toHaveAccessibleName("Wiederholen: aus");
  await expect(repeat).not.toHaveClass(/\bon\b/);
  await repeat.click();
  await expect(reply).toHaveText("Wiederholung an: Das Lied läuft in Dauerschleife.");
  await expect(repeat).toHaveAccessibleName("Wiederholen: Lied");
  await expect(repeat).toHaveClass(/\bon\b/);
  await expect(repeat).toHaveAttribute("title", "Lied wird wiederholt · antippen: endlos weiterspielen");
  await repeat.click();
  await expect(reply).toHaveText("Endloswiedergabe an: Nach dem letzten Lied geht die Musik weiter.");
  await expect(repeat).toHaveAccessibleName("Wiederholen: endlos");
  await expect(repeat.locator("path.line")).toHaveCount(1);
  await repeat.click();
  await expect(reply).toHaveText("Endloswiedergabe aus: Nach dem letzten Lied ist Schluss.");
  await expect(repeat).toHaveAccessibleName("Wiederholen: aus");
  await expect(repeat).not.toHaveClass(/\bon\b/);
  await shuffle.click();
  await expect(reply).toHaveText("Zufallswiedergabe an.");
  await expect(shuffle).toHaveAttribute("aria-pressed", "true");
  await shuffle.click();
  await expect(reply).toHaveText("Zufallswiedergabe aus.");
  await expect(shuffle).toHaveAttribute("aria-pressed", "false");

  // Ein Sender mischt selbst: Beide Schalter werden blass, ein Tipp erklärt, warum.
  await page.getByRole("button", { name: "Don't Know Why – Norah Jones" }).click();
  await expect(reply).toHaveText("Ich spiele einen Sender zu Don't Know Why von Norah Jones.");
  await expect(repeat).toHaveClass(/unknown/);
  await expect(shuffle).toHaveClass(/unknown/);
  await repeat.click();
  await expect(reply).toHaveText("Bei einem Sender geht das nicht: Er sucht die Lieder selbst aus.");
  await expect(repeat).toHaveAccessibleName("Wiederholen");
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

test("kopiert die Header-Zeile für den Siri-Kurzbefehl", async ({ page, context }) => {
  const errors = collectErrors(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`/#token=${E2E_TOKEN}`);
  await page.getByRole("button", { name: "Schlüssel", exact: true }).click();
  await page.getByRole("button", { name: "Schlüssel für Siri kopieren" }).click();
  await expect(page.getByRole("status")).toHaveText(/^Kopiert\. Im Siri-Kurzbefehl/);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`Bearer ${E2E_TOKEN}`);
  expect(errors).toEqual([]);
});

test("zeigt die Header-Zeile zum Abschreiben, wenn Kopieren nicht geht", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
  });
  await page.goto(`/#token=${E2E_TOKEN}`);
  await page.getByRole("button", { name: "Schlüssel", exact: true }).click();
  await page.getByRole("button", { name: "Schlüssel für Siri kopieren" }).click();
  const field = page.getByLabel("Kopieren ging nicht. Hier markieren und kopieren:");
  await expect(field).toHaveValue(`Bearer ${E2E_TOKEN}`);
  await expect(field).toBeFocused();
  expect(await field.evaluate((input: HTMLInputElement) => input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0))).toBe(
    `Bearer ${E2E_TOKEN}`,
  );
});

test("startet den Pi erst nach der Rückfrage neu", async ({ page }) => {
  rmSync(E2E_REBOOT_FILE, { force: true });
  const errors = collectErrors(page);
  await page.goto(`/#token=${E2E_TOKEN}`);
  await page.getByRole("button", { name: "Pi neu starten" }).click();
  const ask = page.getByRole("group", { name: "Neustart bestätigen" });
  await expect(ask).toContainText("Den Pi wirklich neu starten?");
  await ask.getByRole("button", { name: "Abbrechen" }).click();
  await expect(ask).toHaveCount(0);
  expect(existsSync(E2E_REBOOT_FILE)).toBe(false);

  await page.getByRole("button", { name: "Pi neu starten" }).click();
  await ask.getByRole("button", { name: "Ja, neu starten" }).click();
  await expect(page.locator(".answer.latest .reply")).toHaveText("Der Pi startet neu. In etwa einer Minute ist HeyPi wieder da.");
  await expect(ask).toHaveCount(0);
  expect(existsSync(E2E_REBOOT_FILE)).toBe(true);
  rmSync(E2E_REBOOT_FILE, { force: true });
  expect(errors).toEqual([]);
});

test("macht per Klick auf den Titel einen Sender aus dem laufenden Lied", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto(`/#token=${E2E_TOKEN}`);
  await page.getByRole("textbox", { name: "Befehl" }).fill("spiel Musik von Norah Jones");
  await page.keyboard.press("Enter");
  const title = page.getByRole("button", { name: "Don't Know Why – Norah Jones" });
  await expect(title).toHaveAttribute("title", "Sender aus diesem Lied erstellen");
  await title.click();
  await expect(page.locator(".answer.latest .said")).toHaveText("„Sender aus diesem Lied“");
  await expect(page.locator(".answer.latest .reply")).toHaveText("Ich spiele einen Sender zu Don't Know Why von Norah Jones.");

  await page.getByRole("textbox", { name: "Befehl" }).fill("Spiel Radio Bayern 3");
  await page.keyboard.press("Enter");
  await expect(page.locator(".now .title")).toHaveText("BAYERN 3");
  await expect(page.locator(".now .link")).toHaveCount(0);
  await expect(page.locator(".volume")).toHaveText(/^Lautstärke \d+ %$/);
  expect(errors).toEqual([]);
});

test("merkt sich das laufende Lied mit dem Stern als Favorit und erklärt ihn beim Radiosender", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto(`/#token=${E2E_TOKEN}`);
  await page.getByRole("textbox", { name: "Befehl" }).fill("spiel Hallelujah von Leonard Cohen");
  await page.keyboard.press("Enter");
  await expect(page.locator(".now .title")).toHaveText("Hallelujah – Leonard Cohen");
  const star = page.locator(".now .star");
  await expect(star).toHaveAccessibleName("Als Favorit merken");
  await expect(star).toHaveClass(/\boff\b/);
  await star.click();
  await expect(page.locator(".answer.latest .said")).toHaveText("„Lied als Favorit merken“");
  await expect(page.locator(".answer.latest .reply")).toHaveText("Hallelujah ist jetzt ein Favorit.");
  await expect(star).toHaveClass(/\bon\b/);
  await expect(star).toHaveAccessibleName("Schon ein Favorit");
  await expect(star).toHaveAttribute("title", "Schon ein Favorit – entfernen geht in Apple Music");
  // Ein zweites Mal entfernt nichts: Music Assistant meldete Apple sonst „Weniger vorschlagen“.
  await star.click();
  await expect(page.locator(".answer.latest .reply")).toHaveText("Hallelujah ist schon ein Favorit.");
  await expect(star).toHaveClass(/\bon\b/);

  await page.getByRole("textbox", { name: "Befehl" }).fill("Spiel Radio Bayern 3");
  await page.keyboard.press("Enter");
  await expect(page.locator(".now .title")).toHaveText("BAYERN 3");
  await expect(star).toHaveClass(/\bunknown\b/);
  await star.click();
  await expect(page.locator(".answer.latest .reply")).toHaveText("Bei einem Radiosender kenne ich das einzelne Lied nicht. Favoriten gehen nur mit Liedern.");
  expect(errors).toEqual([]);
});

test("holt frühere Eingaben mit ↑ und ↓ zurück, wie im Terminal", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto(`/#token=${E2E_TOKEN}`);
  const field = page.getByRole("textbox", { name: "Befehl" });
  // Am Rechner hat das Feld gleich den Fokus.
  await expect(field).toBeFocused();
  for (const text of ["spiel Musik von Queen", "Pause", "weiter"]) {
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
    await expect(page.locator(".answer.latest .said")).toHaveText(`„${text}“`);
  }
  await page.keyboard.type("Lautst");
  const values: string[] = [];
  for (const key of ["ArrowUp", "ArrowUp", "ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowDown"]) {
    await page.keyboard.press(key);
    values.push(await field.inputValue());
  }
  expect(values).toEqual(["weiter", "Pause", "spiel Musik von Queen", "spiel Musik von Queen", "Pause", "weiter", "Lautst"]);
  await page.keyboard.press("Escape");
  await expect(field).toHaveValue("");

  // Der Verlauf bleibt im Browser; lostippen landet im Feld, auch wenn es keinen Fokus hat.
  await page.reload();
  await page.locator("h1").click();
  await expect(field).not.toBeFocused();
  await page.keyboard.type("Pau");
  await expect(field).toHaveValue("Pau");
  await expect(field).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("ArrowUp");
  await expect(field).toHaveValue("weiter");
  expect(errors).toEqual([]);
});

test("zeigt unter „Befehle“ alle Sätze; ein Klick legt sie ins Feld", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto(`/#token=${E2E_TOKEN}`);
  await page.getByRole("button", { name: "Befehle" }).click();
  const guide = page.getByRole("dialog", { name: "Befehle" });
  await expect(guide).toBeVisible();
  await expect(guide.getByRole("button", { name: "Sender aus diesem Lied" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(guide).toBeHidden();

  await page.getByRole("button", { name: "Befehle" }).click();
  await guide.getByRole("button", { name: "Lautstärke 30 Prozent" }).click();
  await expect(guide).toBeHidden();
  const field = page.getByRole("textbox", { name: "Befehl" });
  await expect(field).toHaveValue("Lautstärke 30 Prozent");
  await expect(field).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".answer.latest .reply")).toHaveText("Lautstärke 30 Prozent.");

  await page.getByRole("button", { name: "Befehle" }).click();
  await guide.getByRole("button", { name: "Schließen" }).click();
  await expect(guide).toBeHidden();
  expect(errors).toEqual([]);
});

for (const width of [320, 360, 390, 1000]) {
  test(`hält Kopf, Steuerleiste und Fußzeile bei ${width} px knapp`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.route("**/api/status", (route) =>
      route.fulfill({
        json: {
          version: "0.10.12",
          musik: {
            erreichbar: true,
            zustand: "playing",
            titel: "Bohemian Rhapsody (Remastered 2011, Live)",
            kuenstler: "Queen",
            art: "track",
            lautstaerke: 100,
            wiederholen: "one",
            zufall: false,
          },
        },
      }),
    );
    await page.goto(`/#token=${E2E_TOKEN}`);
    await expect(page.locator(".version")).toHaveText("Version 0.10.12");
    // Breite Schrift wie auf den GitHub-Rechnern (DejaVu Sans), damit auch hier auffällt, was dort umbricht.
    await page.evaluate(() => document.documentElement.style.setProperty("font-family", '"DejaVu Sans", sans-serif'));
    // Je eine Zeile: Titel (gekürzt), Lautstärke und die beiden Zeilen der Fußzeile. Unter 360 px (älteres iPhone SE)
    // darf die Fußzeile umbrechen: Mit breiter Schrift wie auf den GitHub-Rechnern passt „Antworten vorlesen · Version …“ nicht.
    const footer = width >= 360 ? await page.locator(".bottom-row").all() : [];
    for (const line of [page.locator(".now"), page.locator(".volume"), ...footer]) {
      const { height, lineHeight } = await line.evaluate((element) => ({
        height: element.getBoundingClientRect().height,
        lineHeight: parseFloat(getComputedStyle(element).lineHeight),
      }));
      expect(height).toBeLessThan(lineHeight * 1.6);
    }
    // Sieben Symbolknöpfe in einer Reihe, keiner schmaler als ein Finger.
    const buttons = page.locator(".quick button");
    await expect(buttons).toHaveCount(7);
    await expect(page.getByRole("button", { name: "Wiederholen: Lied" })).toHaveClass(/\bon\b/);
    const boxes = await buttons.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().toJSON() as DOMRect));
    expect(new Set(boxes.map((box) => Math.round(box.top))).size).toBe(1);
    for (const box of boxes) {
      expect(box.width).toBeGreaterThanOrEqual(34);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
}
