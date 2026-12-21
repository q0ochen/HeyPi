import { describe, expect, it } from "vitest";
import { reloadOnNewToken, Settings, tokenFromHash, type KeyValueStore } from "./settings";

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const brokenStore: KeyValueStore = {
  getItem: () => {
    throw new Error("gesperrt");
  },
  setItem: () => {
    throw new Error("gesperrt");
  },
  removeItem: () => {
    throw new Error("gesperrt");
  },
};

describe("Einstellungen im Browser", () => {
  it("liest den Schlüssel aus der Adresse", () => {
    expect(tokenFromHash("#token=abc%2Bdef")).toBe("abc+def");
    expect(tokenFromHash("#token=")).toBeNull();
    expect(tokenFromHash("")).toBeNull();
  });

  it("merkt sich Schlüssel und Vorlesen", () => {
    const store = memoryStore();
    const settings = new Settings(store);
    expect(settings.token).toBeNull();
    expect(settings.speak).toBe(true);
    settings.token = "0123456789abcdef";
    settings.speak = false;
    expect(new Settings(store).token).toBe("0123456789abcdef");
    expect(new Settings(store).speak).toBe(false);
    settings.token = null;
    expect(store.data.has("heypi.zugang")).toBe(false);
  });

  it("merkt sich frühere Eingaben", () => {
    const store = memoryStore();
    expect(new Settings(store).history).toEqual([]);
    new Settings(store).history = ["spiel Queen", "Pause"];
    expect(new Settings(store).history).toEqual(["spiel Queen", "Pause"]);
    store.data.set("heypi.verlauf", "kaputt");
    expect(new Settings(store).history).toEqual([]);
  });

  it("merkt sich die Statusseite, damit die Zeile auch ohne den Pi kommt", () => {
    const store = memoryStore();
    expect(new Settings(store).statusPage).toBeNull();
    new Settings(store).statusPage = "https://status.pi.e-ip.eu/";
    expect(new Settings(store).statusPage).toBe("https://status.pi.e-ip.eu/");
    new Settings(store).statusPage = null;
    expect(store.data.size).toBe(0);
  });

  it("kommt ohne nutzbaren Speicher aus", () => {
    for (const store of [null, brokenStore]) {
      const settings = new Settings(store);
      settings.token = "0123456789abcdef";
      settings.speak = false;
      settings.history = ["Pause"];
      settings.statusPage = "https://status.pi.e-ip.eu/";
      expect(settings.statusPage).toBe("https://status.pi.e-ip.eu/");
      expect(settings.token).toBe("0123456789abcdef");
      expect(settings.speak).toBe(false);
      expect(settings.history).toEqual(["Pause"]);
    }
  });
});

describe("Countdown im Browser", () => {
  const countdown = { ende: "2027-01-04T11:00:00.000Z", titel: "Ferien", an: true };

  it("merkt sich den letzten Countdown vom Pi, damit er auch unterwegs ohne Pi oben steht", () => {
    const store = memoryStore();
    const settings = new Settings(store);
    expect(settings.countdown).toBeNull();
    settings.countdown = countdown;
    expect(new Settings(store).countdown).toEqual(countdown);
    settings.countdown = null;
    expect(store.data.has("heypi.countdown")).toBe(false);
  });

  it("überhört Unbrauchbares im Speicher", () => {
    const store = memoryStore();
    store.data.set("heypi.countdown", "{kaputt");
    expect(new Settings(store).countdown).toBeNull();
    store.data.set("heypi.countdown", JSON.stringify({ ende: "nie", titel: null, an: true }));
    expect(new Settings(store).countdown).toBeNull();
  });

  it("merkt sich je Gerät, ob er zugeklappt ist", () => {
    const store = memoryStore();
    const settings = new Settings(store);
    expect(settings.countdownFolded).toBe(false);
    settings.countdownFolded = true;
    expect(new Settings(store).countdownFolded).toBe(true);
    settings.countdownFolded = false;
    expect(store.data.has("heypi.countdown.zu")).toBe(false);
  });

  it("kommt ohne nutzbaren Speicher aus", () => {
    const settings = new Settings(brokenStore);
    settings.countdown = countdown;
    settings.countdownFolded = true;
    expect(settings.countdown).toEqual(countdown);
    expect(settings.countdownFolded).toBe(true);
  });
});

describe("neuer Startlink bei laufender Seite", () => {
  function setup(hash: string): { fire: () => void; reloads: () => number; place: { hash: string } } {
    let listener: (() => void) | null = null;
    let count = 0;
    const place = { hash, reload: () => void (count += 1) };
    reloadOnNewToken({ addEventListener: (_type: string, handler: () => void) => void (listener = handler) } as unknown as Window, place);
    return { fire: () => listener?.(), reloads: () => count, place };
  }

  it("lädt neu, wenn hinter „#“ ein Schlüssel ankommt", () => {
    const page = setup("");
    page.place.hash = "#token=neu";
    page.fire();
    expect(page.reloads()).toBe(1);
  });

  it("bleibt bei anderen Sprungmarken stehen", () => {
    const page = setup("");
    page.place.hash = "#oben";
    page.fire();
    page.place.hash = "#token=";
    page.fire();
    expect(page.reloads()).toBe(0);
  });
});
