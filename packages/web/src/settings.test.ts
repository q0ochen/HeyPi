import { describe, expect, it } from "vitest";
import { Settings, tokenFromHash, type KeyValueStore } from "./settings";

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
