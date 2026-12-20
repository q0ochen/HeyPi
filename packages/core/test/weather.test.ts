import { describe, expect, it } from "vitest";
import { renderWeek, textWidth } from "../src/textview/render";
import { degrees, isWeatherIcon, weatherLines, weatherWord, type WeatherResponse } from "../src/weather";

const WINTER: WeatherResponse = {
  ort: "Sonneberg",
  stand: "2026-12-08T15:25:00.000Z",
  jetzt: { temperatur: 4.2, wetter: "cloudy" },
  heute: { tag: "2026-12-08", min: 1.6, max: 6.3, wetter: "cloudy", nass: { wetter: "rain", ab: 16 } },
  morgen: { tag: "2026-12-09", min: -1.4, max: 2.8, wetter: "snow", nass: { wetter: "snow", ab: 9 } },
  warnungen: ["Glätte"],
  quelle: "Deutscher Wetterdienst (über Bright Sky)",
};

/** Was die Konsole zeigt: die erste Fassung, die in `width` Spalten passt. */
function shown(weather: WeatherResponse, width: number): string {
  const lines = weatherLines(weather);
  return lines.find((line) => textWidth(line) <= width) ?? `zu lang: ${lines.at(-1)}`;
}

describe("Wetterzeile der Konsole", () => {
  it("schreibt Temperaturen gerundet, mit echtem Minus und nie „−0“", () => {
    expect(degrees(4.2, true)).toBe("4 °C");
    expect(degrees(-1.4, false)).toBe("−1°");
    expect(degrees(-0.4, true)).toBe("0 °C");
    expect(degrees(-12.6, true)).toBe("−13 °C");
    expect(weatherWord("partly-cloudy-night")).toBe("wolkig");
    expect(isWeatherIcon("snow")).toBe(true);
    expect(isWeatherIcon("toString")).toBe(false);
  });

  it("nennt ausführlich Ort, jetzt, Warnung, heute und morgen", () => {
    expect(weatherLines(WINTER)[0]).toBe("Sonneberg 4 °C, bedeckt · Warnung: Glätte · heute 2 bis 6 °C, Regen ab 16 Uhr · morgen −1 bis 3 °C, Schnee");
  });

  it("passt in die Woche (100 Zeichen neben „Stand 16:25“) und in die Liste (43)", () => {
    expect(shown(WINTER, 100)).toBe("Sonneberg 4°, bedeckt · Warnung: Glätte · heute 2 bis 6°, Regen ab 16 Uhr · morgen −1 bis 3°, Schnee");
    expect(shown(WINTER, 43)).toBe("4° · Warnung: Glätte · morgen −1 bis 3°");
    const calm = { ...WINTER, warnungen: [], heute: { ...WINTER.heute!, nass: null } };
    expect(shown(calm, 43)).toBe("4° · heute 2 bis 6° · morgen −1 bis 3°");
    expect(shown({ ...WINTER, ort: "Bamberg", warnungen: ["Glätte", "Frost"] }, 100)).toBe(
      "Bamberg 4° · Warnung: Glätte, Frost · heute 2 bis 6°, Regen ab 16 Uhr · morgen −1 bis 3°, Schnee",
    );
    // Jede Fassung ist kürzer als die vorige.
    const lines = weatherLines(WINTER);
    expect(lines.map(textWidth)).toEqual([...lines.map(textWidth)].sort((a, b) => b - a));
  });

  it("zeigt gleiche Werte einmal und lässt Fehlendes weg", () => {
    const flat = { ...WINTER, warnungen: [], jetzt: { temperatur: null, wetter: null }, heute: { ...WINTER.heute!, min: 3.4, max: 2.6, nass: null }, morgen: null };
    expect(weatherLines(flat)[0]).toBe("Sonneberg · heute 3 °C");
  });

  it("sagt, warum es kein Wetter gibt", () => {
    expect(weatherLines(null)).toEqual(["Lade das Wetter …"]);
    expect(weatherLines(null, "HeyPi ist gerade nicht erreichbar.")).toEqual(["Wetter: HeyPi ist gerade nicht erreichbar."]);
    const none: WeatherResponse = { ...WINTER, ort: null, jetzt: null, heute: null, morgen: null, warnungen: [], fehler: "Kein Ort eingerichtet – auf dem Pi: sudo heypi wetter" };
    expect(weatherLines(none)).toEqual(["Wetter: Kein Ort eingerichtet – auf dem Pi: sudo heypi wetter"]);
    // Mit Daten zählt der letzte Stand, auch wenn der letzte Abruf scheiterte.
    expect(weatherLines({ ...WINTER, fehler: "Bright Sky ist nicht erreichbar." }, "egal")[0]).toContain("Sonneberg 4 °C");
  });

  it("steht in der Konsole unten, neben dem Stand des Kalenders", () => {
    const view = renderWeek({
      monday: "2026-12-07",
      calendar: null,
      music: weatherLines(WINTER),
      note: null,
      prompt: null,
      nowMs: Date.parse("2026-12-08T16:25:00+01:00"),
      zone: "Europe/Berlin",
      width: 113,
      height: 30,
      offset: null,
      color: "none",
      interactive: false,
      corner: "Stand 16:25",
    });
    const bottom = view.lines.at(-1) ?? "";
    expect(bottom).toBe("Sonneberg 4°, bedeckt · Warnung: Glätte · heute 2 bis 6°, Regen ab 16 Uhr · morgen −1 bis 3°, Schnee  Stand 16:25");
    expect(textWidth(bottom)).toBe(113);
  });
});
