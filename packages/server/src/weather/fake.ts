import { addDays, dayAt, type WeatherResponse } from "@heypi/core";
import type { Place } from "./places";
import { WEATHER_SOURCE, type WeatherPort } from "./port";

/** Wetter-Attrappe (Entwicklung, Tests): immer dasselbe Winterwetter, mit einer Warnung. */
export class FakeWeather implements WeatherPort {
  constructor(
    private readonly zone: string,
    private readonly now: () => number = Date.now,
  ) {}

  async weather(place: Place): Promise<WeatherResponse> {
    const nowMs = this.now();
    const today = dayAt(nowMs, this.zone);
    return {
      ort: place.name,
      stand: new Date(nowMs).toISOString(),
      jetzt: { temperatur: 4.2, wetter: "cloudy" },
      heute: { tag: today, min: 1.6, max: 6.3, wetter: "cloudy", nass: { wetter: "rain", ab: 16 } },
      morgen: { tag: addDays(today, 1), min: -1.4, max: 2.8, wetter: "snow", nass: { wetter: "snow", ab: 9 } },
      warnungen: ["Glätte"],
      quelle: WEATHER_SOURCE,
    };
  }
}
