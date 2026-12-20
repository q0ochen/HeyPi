import { describe, expect, it } from "vitest";
import { BrightSkyError, BrightSkyWeather, eventName, summarize, type FetchJson } from "../src/weather/brightsky";
import { findPlace, parsePlaces, placeFor, type Place } from "../src/weather/places";

const ZONE = "Europe/Berlin";
/** Sonntag, 20. Dezember 2026, 12:30 Uhr in Berlin. */
const NOW = Date.parse("2026-12-20T12:30:00+01:00");
const BAMBERG: Place = parsePlaces("Bamberg 192.168.178.0/24 49.89 10.89")[0];

/** Stundenwerte wie von Bright Sky (/weather mit tz=Europe/Berlin): 20.12. 0 Uhr bis 22.12. 0 Uhr, 49 Stunden. */
function hourly(adjust: (index: number, hour: number) => { temperature?: number | null; icon?: string | null } = () => ({})) {
  const start = Date.parse("2026-12-20T00:00:00+01:00");
  const weather = Array.from({ length: 49 }, (_unused, index) => {
    const at = new Date(start + index * 3_600_000);
    const hour = index % 24;
    const local = `2026-12-${String(20 + Math.floor(index / 24)).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00+01:00`;
    const night = hour < 8 || hour >= 17;
    const base = { temperature: 2 + Math.round(4 * Math.sin(((hour - 8) / 24) * 2 * Math.PI) * 10) / 10, icon: night ? "partly-cloudy-night" : "cloudy" };
    return {
      timestamp: local,
      source_id: index < 13 ? 6223 : 2252,
      precipitation: 0,
      precipitation_probability: index < 13 ? null : 20,
      condition: "dry",
      cloud_cover: 90,
      ...base,
      ...adjust(index, hour),
      _check: at.toISOString(),
    };
  });
  return { weather, sources: [] };
}

describe("Orte für das Wetter", () => {
  it("liest Name, Netze und Koordinaten; Namen dürfen Leerzeichen haben", () => {
    const places = parsePlaces(" Sonneberg 192.168.137.0/24,10.6.0.5 50.35 11.17 ;; Bad Staffelstein 192.168.1.0/24 50,10 11,0 ");
    expect(places.map((place) => [place.name, place.networks.map((net) => net.text), place.lat, place.lon])).toEqual([
      ["Sonneberg", ["192.168.137.0/24", "10.6.0.5"], 50.35, 11.17],
      ["Bad Staffelstein", ["192.168.1.0/24"], 50.1, 11],
    ]);
    expect(parsePlaces(undefined)).toEqual([]);
    expect(parsePlaces("  ")).toEqual([]);
  });

  it.each([
    ["Bamberg 49.89 10.89", /erwartet „Name Netz Breite Länge“/],
    ["Bamberg 192.168.178/24 49.89 10.89", /ist kein Netz/],
    ["Bamberg 192.168.178.256/24 49.89 10.89", /ist kein Netz/],
    ["Bamberg 192.168.178.0/24 91 10.89", /keine Koordinaten/],
    ["Bamberg 192.168.178.0/24 49.89 Ost", /keine Koordinaten/],
    ["Bamberg 10.0.0.0/8 1 1; bamberg 10.0.0.0/8 1 1", /steht zweimal da/],
    [`${"x".repeat(41)} 10.0.0.0/8 1 1`, /zu lang/],
    [Array.from({ length: 11 }, (_unused, index) => `Ort${index} 10.0.${index}.0/24 1 1`).join(";"), /Höchstens 10 Orte/],
  ])("lehnt „%s“ ab", (value, message) => {
    expect(() => parsePlaces(value)).toThrow(message);
  });

  it("findet den Ort am Netz des Aufrufers, auch in der IPv6-Schreibweise", () => {
    const places = parsePlaces("Sonneberg 192.168.137.0/24 50.35 11.17; Bamberg 192.168.178.0/24 49.89 10.89; Laptop 10.6.0.5 1 1");
    expect(placeFor(places, "192.168.178.175")?.name).toBe("Bamberg");
    expect(placeFor(places, "192.168.178.1")?.name).toBe("Bamberg");
    expect(placeFor(places, "::ffff:192.168.137.42")?.name).toBe("Sonneberg");
    expect(placeFor(places, "10.6.0.5")?.name).toBe("Laptop");
    expect(placeFor(places, "10.6.0.6")).toBeNull();
    expect(placeFor(places, "192.168.179.1")).toBeNull();
    expect(placeFor(places, "fe80::1")).toBeNull();
    expect(placeFor(parsePlaces("Überall 0.0.0.0/0 1 1"), "8.8.8.8")?.name).toBe("Überall");
    expect(findPlace(places, " bamberg ")?.name).toBe("Bamberg");
    expect(findPlace(places, "Nürnberg")).toBeNull();
  });
});

describe("Wetter aus den Daten von Bright Sky", () => {
  it("fasst jetzt, heute ab jetzt und morgen tagsüber zusammen", () => {
    const raw = {
      hourly: hourly((index, hour) => {
        // Heute ab 16 Uhr Regen, morgen von 9 bis 12 Uhr Schnee; morgen früh um 7 ist es noch Nacht.
        if (index < 24 && hour >= 16 && hour <= 18) return { icon: "rain" };
        if (index >= 24 && index < 48 && hour >= 9 && hour <= 12) return { icon: "snow", temperature: -1.4 };
        if (index >= 24 && index < 48 && hour === 7) return { icon: "clear-night" };
        return {};
      }),
      current: { weather: { temperature: 4.1, icon: "cloudy", condition: "dry" }, sources: [] },
      alerts: { alerts: [], location: { name_short: "Bamberg" } },
    };
    const weather = summarize(raw, NOW, ZONE, "Bamberg");
    expect(weather).toMatchObject({
      ort: "Bamberg",
      stand: "2026-12-20T11:30:00.000Z",
      jetzt: { temperatur: 4.1, wetter: "cloudy" },
      heute: { tag: "2026-12-20", nass: { wetter: "rain", ab: 16 } },
      morgen: { tag: "2026-12-21", min: -2, wetter: "snow", nass: { wetter: "snow", ab: 9 } },
      warnungen: [],
      quelle: "Deutscher Wetterdienst (über Bright Sky)",
    });
    expect(weather.heute?.min).toBeLessThan(weather.heute?.max ?? Number.NaN);
  });

  it("nennt Regen, der heute schon vorbei ist, nicht, und einen einzelnen Schauer morgen nicht als Tageswetter", () => {
    const raw = {
      hourly: hourly((index, hour) => {
        if (index < 24 && hour === 9) return { icon: "rain" };
        if (index >= 24 && index < 48 && hour === 15) return { icon: "rain" };
        if (index >= 24 && index < 48 && hour >= 8 && hour <= 16) return { icon: "clear-day" };
        return {};
      }),
      current: null,
      alerts: null,
    };
    const weather = summarize(raw, NOW, ZONE, "Bamberg");
    expect(weather.heute?.nass).toBeNull();
    expect(weather.morgen).toMatchObject({ wetter: "clear-day", nass: null });
    // Ohne /current_weather: die laufende Stunde aus den Stundenwerten.
    expect(weather.jetzt).toEqual({ temperatur: raw.hourly.weather[12].temperature, wetter: "cloudy" });
  });

  it("sagt nicht „Regen ab 12 Uhr“, wenn es um halb eins schon regnet", () => {
    const raw = { hourly: hourly((index, hour) => (index < 24 && hour >= 11 && hour <= 14 ? { icon: "rain" } : {})), current: null, alerts: null };
    const weather = summarize(raw, NOW, ZONE, "Bamberg");
    expect(weather.jetzt?.wetter).toBe("rain");
    expect(weather.heute?.nass).toBeNull();
  });

  it("nimmt nur geltende Warnungen von heute und morgen, schwerste zuerst, jede einmal", () => {
    const alert = (event: string, severity: string, onset: string, expires: string, status = "actual") => ({
      status,
      severity,
      onset,
      expires,
      event_de: event,
      headline_de: `Amtliche WARNUNG vor ${event}`,
    });
    const raw = {
      hourly: hourly(),
      current: null,
      alerts: {
        alerts: [
          alert("FROST", "minor", "2026-12-20T18:00:00+01:00", "2026-12-21T10:00:00+01:00"),
          alert("GLÄTTE", "moderate", "2026-12-20T10:00:00+01:00", "2026-12-20T20:00:00+01:00"),
          alert("glätte", "minor", "2026-12-21T06:00:00+01:00", "2026-12-21T09:00:00+01:00"),
          alert("STURMBÖEN", "severe", "2026-12-22T03:00:00+01:00", "2026-12-22T12:00:00+01:00"),
          alert("NEBEL", "minor", "2026-12-20T05:00:00+01:00", "2026-12-20T11:00:00+01:00"),
          alert("TEST", "extreme", "2026-12-20T10:00:00+01:00", "2026-12-20T20:00:00+01:00", "test"),
          { event_de: "\u0007STARKER  WIND", severity: "minor" },
          "Unsinn",
        ],
      },
    };
    expect(summarize(raw, NOW, ZONE, "Bamberg").warnungen).toEqual(["Glätte", "Frost", "Starker Wind"]);
  });

  it("schreibt Ereignisse des DWD wie im Satz", () => {
    expect(eventName("GLÄTTE")).toBe("Glätte");
    expect(eventName("STARKER WIND")).toBe("Starker Wind");
    expect(eventName("ORKANARTIGE BÖEN")).toBe("Orkanartige Böen");
    expect(eventName("Frost")).toBe("Frost");
  });

  it("braucht die Stundenwerte", () => {
    expect(() => summarize({ hourly: { error: "kaputt" }, current: null, alerts: null }, NOW, ZONE, "Bamberg")).toThrow(BrightSkyError);
  });
});

describe("Abruf bei Bright Sky", () => {
  function source(answers: Record<string, unknown> = {}) {
    const calls: string[] = [];
    let failing: string | null = null;
    const fetchJson: FetchJson = async (url) => {
      calls.push(url);
      const path = new URL(url).pathname;
      if (failing !== null && (failing === "*" || failing === path)) throw new BrightSkyError("Bright Sky ist nicht erreichbar.");
      if (path in answers) return answers[path];
      if (path === "/weather") return hourly();
      if (path === "/current_weather") return { weather: { temperature: 3, icon: "fog" } };
      return { alerts: [] };
    };
    let now = NOW;
    const errors: string[] = [];
    const weather = new BrightSkyWeather({ zone: ZONE, fetchJson, now: () => now, onError: (place, message) => errors.push(`${place}: ${message}`) });
    return {
      weather,
      calls,
      errors,
      fail: (path: string | null) => (failing = path),
      wait: (minutes: number) => (now += minutes * 60_000),
    };
  }

  it("fragt Stundenwerte, jetzt und Warnungen am Ort ab und merkt sich das 30 Minuten", async () => {
    const { weather, calls, wait } = source();
    const first = await weather.weather(BAMBERG);
    expect(first.jetzt).toEqual({ temperatur: 3, wetter: "fog" });
    expect(calls.map((url) => new URL(url).pathname).sort()).toEqual(["/alerts", "/current_weather", "/weather"]);
    const hourlyUrl = new URL(calls.find((url) => url.includes("/weather?")) ?? "");
    expect(Object.fromEntries(hourlyUrl.searchParams)).toEqual({ lat: "49.89", lon: "10.89", tz: ZONE, date: "2026-12-20", last_date: "2026-12-22" });
    expect(hourlyUrl.origin).toBe("https://api.brightsky.dev");
    wait(29);
    await weather.weather(BAMBERG);
    expect(calls).toHaveLength(3);
    wait(2);
    await weather.weather(BAMBERG);
    expect(calls).toHaveLength(6);
  });

  it("fragt für zwei Anfragen zugleich nur einmal", async () => {
    const { weather, calls } = source();
    const [a, b] = await Promise.all([weather.weather(BAMBERG), weather.weather(BAMBERG)]);
    expect(a).toBe(b);
    expect(calls).toHaveLength(3);
  });

  it("zeigt nach einem Fehler den letzten Stand von heute und versucht es nach 2 Minuten wieder", async () => {
    const { weather, calls, errors, fail, wait } = source();
    await weather.weather(BAMBERG);
    wait(31);
    fail("*");
    const stale = await weather.weather(BAMBERG);
    expect(stale).toMatchObject({ ort: "Bamberg", jetzt: { temperatur: 3 }, fehler: "Bright Sky ist nicht erreichbar." });
    expect(errors).toEqual(["Bamberg: Bright Sky ist nicht erreichbar."]);
    const before = calls.length;
    wait(1);
    expect((await weather.weather(BAMBERG)).fehler).toBe("Bright Sky ist nicht erreichbar.");
    expect(calls).toHaveLength(before);
    fail(null);
    wait(2);
    expect((await weather.weather(BAMBERG)).fehler).toBeUndefined();
    expect(calls.length).toBeGreaterThan(before);
  });

  it("zeigt Daten von gestern nicht als heute", async () => {
    const { weather, fail, wait } = source();
    await weather.weather(BAMBERG);
    wait(24 * 60);
    fail("/weather");
    expect(await weather.weather(BAMBERG)).toMatchObject({ ort: "Bamberg", jetzt: null, heute: null, fehler: "Bright Sky ist nicht erreichbar." });
  });

  it("kommt ohne Warnungen und ohne „jetzt“ aus, aber nicht ohne Stundenwerte", async () => {
    const partial = source();
    partial.fail("/alerts");
    const weather = await partial.weather.weather(BAMBERG);
    expect(weather.warnungen).toEqual([]);
    expect(weather.fehler).toBeUndefined();
    const broken = source({ "/weather": { weather: "kaputt" } });
    expect((await broken.weather.weather(BAMBERG)).fehler).toBe("Bright Sky liefert keine Stundenwerte.");
  });
});
