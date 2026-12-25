import { describe, expect, it } from "vitest";
import {
  isPowerlineBusy,
  isPowerlineFinal,
  POWERLINE_OUTCOMES,
  powerlineBrief,
  powerlineSentence,
  powerlineSince,
  readPowerlineState,
  type PowerlineState,
} from "../src/powerline";

const BEGINN = "2026-12-25T00:31:05.000Z";
const ENDE = "2026-12-25T00:31:16.000Z";

describe("readPowerlineState", () => {
  it("übernimmt einen fertigen Lauf mit allen Angaben", () => {
    expect(
      readPowerlineState({
        fassung: "1",
        zustand: "geklappt",
        beginn: "2026-12-25T00:31:05Z",
        ende: ENDE,
        weg: "kabel",
        dauer: 8.4,
        notweg: false,
        kabel: true,
      }),
    ).toEqual({ zustand: "geklappt", beginn: BEGINN, ende: ENDE, weg: "kabel", dauer: 8, notweg: false, kabel: true });
  });

  it("nimmt den Schritt nur bei einem laufenden Neustart und kein Ende", () => {
    expect(readPowerlineState({ zustand: "laeuft", schritt: "wartet", beginn: BEGINN, ende: ENDE, weg: "wlan" })).toEqual({
      zustand: "laeuft",
      schritt: "wartet",
      beginn: BEGINN,
      weg: "wlan",
    });
    expect(readPowerlineState({ zustand: "geklappt", schritt: "wartet", beginn: BEGINN })).toEqual({ zustand: "geklappt", beginn: BEGINN });
  });

  it("lässt Unbekanntes und Unsinn weg", () => {
    expect(
      readPowerlineState({
        zustand: "keine-antwort",
        beginn: "gestern",
        ende: 12,
        weg: "funk",
        dauer: -3,
        notweg: "ja",
        kabel: 1,
        kennziffer: 999,
        adresse: "02:00:00:00:00:01",
        meldung: "geheim",
      }),
    ).toEqual({ zustand: "keine-antwort" });
    expect(readPowerlineState({ zustand: "geklappt", dauer: Number.NaN, kennziffer: 2.6 })).toEqual({ zustand: "geklappt", kennziffer: 3 });
    expect(readPowerlineState({ zustand: "laeuft", schritt: "tanzt" })).toEqual({ zustand: "laeuft" });
    expect(readPowerlineState({ zustand: "geklappt", beginn: "x".repeat(41) })).toEqual({ zustand: "geklappt" });
  });

  it("erkennt keinen Zustand in Unbrauchbarem", () => {
    for (const value of [null, undefined, 3, "geklappt", [], {}, { zustand: "bereit" }, { zustand: "angefordert" }, { zustand: "GEKLAPPT" }]) {
      expect(readPowerlineState(value)).toBeNull();
    }
  });

  it("kennt jedes Ergebnis", () => {
    for (const zustand of POWERLINE_OUTCOMES) expect(readPowerlineState({ zustand })).toEqual({ zustand });
  });
});

describe("Zustand", () => {
  it("läuft, solange angefordert oder unterwegs", () => {
    expect(isPowerlineBusy({ zustand: "angefordert", angefordert: BEGINN })).toBe(true);
    expect(isPowerlineBusy({ zustand: "laeuft", beginn: BEGINN })).toBe(true);
    expect(isPowerlineBusy({ zustand: "geklappt" })).toBe(false);
    expect(isPowerlineBusy({ zustand: "bereit" })).toBe(false);
    expect(isPowerlineBusy(null)).toBe(false);
  });

  it("ist fertig mit jedem Ergebnis", () => {
    for (const zustand of POWERLINE_OUTCOMES) expect(isPowerlineFinal({ zustand })).toBe(true);
    for (const zustand of ["bereit", "angefordert", "laeuft"] as const) expect(isPowerlineFinal({ zustand })).toBe(false);
    expect(isPowerlineFinal(undefined)).toBe(false);
  });

  it("weiß, wann der Lauf begann oder angefordert wurde", () => {
    expect(powerlineSince({ zustand: "geklappt", beginn: BEGINN })).toBe(Date.parse(BEGINN));
    expect(powerlineSince({ zustand: "nicht-gestartet", angefordert: ENDE })).toBe(Date.parse(ENDE));
    expect(powerlineSince({ zustand: "geklappt" })).toBeNaN();
  });
});

describe("Sätze", () => {
  const sentence = (state: PowerlineState) => powerlineSentence(state);

  it("sagt, wie lange es gedauert hat", () => {
    expect(sentence({ zustand: "geklappt", dauer: 8, weg: "kabel", kabel: true })).toBe("Geklappt: Der Powerline-Adapter war nach 8 Sekunden wieder da.");
    expect(sentence({ zustand: "geklappt", dauer: 1 })).toBe("Geklappt: Der Powerline-Adapter war nach 1 Sekunde wieder da.");
    expect(sentence({ zustand: "geklappt" })).toBe("Geklappt: Der Powerline-Adapter ist wieder da.");
  });

  it("erwähnt den Weg zurück ans Kabel nur, wenn es darauf ankommt", () => {
    expect(sentence({ zustand: "geklappt", dauer: 8, notweg: true, kabel: true })).toBe(
      "Geklappt: Der Powerline-Adapter war nach 8 Sekunden wieder da. Der Pi ist zurück am Kabel.",
    );
    expect(sentence({ zustand: "geklappt", dauer: 8, notweg: true, kabel: false })).toBe(
      "Geklappt: Der Powerline-Adapter war nach 8 Sekunden wieder da. Zurück am Kabel ist der Pi aber noch nicht.",
    );
    expect(sentence({ zustand: "geklappt", dauer: 8, notweg: false, kabel: false })).toBe(
      "Geklappt: Der Powerline-Adapter war nach 8 Sekunden wieder da. Über das Kabel erreicht der Pi die Fritzbox aber noch nicht.",
    );
  });

  it("hat für jeden Zustand einen ganzen Satz", () => {
    for (const zustand of [...POWERLINE_OUTCOMES, "bereit", "angefordert", "laeuft"] as const) {
      const text = sentence({ zustand });
      expect(text.length).toBeGreaterThan(20);
      expect(text).toMatch(/[.…:]$|powerline$|suchen$/);
    }
    expect(sentence({ zustand: "keine-antwort" })).toContain("nichts geschickt");
    expect(sentence({ zustand: "nicht-neu-gestartet", kennziffer: 1 })).toBe("Der Powerline-Adapter hat das Neustarten abgelehnt (Kennziffer 1).");
    expect(sentence({ zustand: "laeuft", schritt: "wartet" })).toBe("Der Powerline-Adapter startet neu …");
  });

  it("fasst den letzten Lauf kurz zusammen", () => {
    expect(powerlineBrief({ zustand: "geklappt", dauer: 8 })).toBe("nach 8 Sekunden wieder da");
    expect(powerlineBrief({ zustand: "geklappt" })).toBe("wieder da");
    expect(powerlineBrief({ zustand: "keine-antwort" })).toBe("Adapter antwortete nicht");
    expect(powerlineBrief({ zustand: "nicht-zurueck" })).toBe("nicht wieder da");
    expect(powerlineBrief({ zustand: "nicht-neu-gestartet", kennziffer: 1 })).toBe("nicht neu gestartet");
    for (const zustand of ["fehler", "abgebrochen", "nicht-gestartet", "nicht-eingerichtet"] as const) expect(powerlineBrief({ zustand })).toBe("nicht geklappt");
    expect(powerlineBrief({ zustand: "laeuft" })).toBe("startet gerade neu");
  });
});
