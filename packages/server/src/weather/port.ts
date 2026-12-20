import type { WeatherResponse } from "@heypi/core";
import type { Place } from "./places";

/** Woher das Wetter stammt; die Nutzungsbedingungen des DWD verlangen die Quelle. */
export const WEATHER_SOURCE = "Deutscher Wetterdienst (über Bright Sky)";

/** Wetter am Ort: jetzt, heute, morgen und Warnungen. */
export interface WeatherPort {
  weather(place: Place): Promise<WeatherResponse>;
}

/** Antwort ohne Daten, mit einem Satz, warum. */
export function noWeather(place: string | null, reason: string): WeatherResponse {
  return { ort: place, stand: null, jetzt: null, heute: null, morgen: null, warnungen: [], quelle: WEATHER_SOURCE, fehler: reason };
}
