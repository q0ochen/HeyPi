// Orte für das Wetter (HEYPI_ORTE): Name, Netze und Koordinaten. Welcher Ort gilt, erkennt der Server an der Adresse
// des Aufrufers – am Fernseher ist nichts einzustellen. Die Orte stehen nur auf dem Pi, nicht im Code (Repo öffentlich).

export interface Network {
  /** So geschrieben, wie es in der Einstellung steht, z. B. „192.168.178.0/24“. */
  readonly text: string;
  readonly base: number;
  readonly bits: number;
}

export interface Place {
  readonly name: string;
  readonly networks: readonly Network[];
  /** Breite und Länge in Grad, z. B. die Ortsmitte. */
  readonly lat: number;
  readonly lon: number;
}

export const MAX_PLACES = 10;
const MAX_NAME = 40;

function ipv4(text: string): number | null {
  const parts = text.split(".");
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return null;
  return parts.reduce((value, part) => value * 256 + Number(part), 0);
}

function mask(bits: number): number {
  return bits === 0 ? 0 : (2 ** 32 - 2 ** (32 - bits)) >>> 0;
}

function network(text: string): Network | null {
  const [address, bitsText, extra] = text.split("/");
  if (extra !== undefined) return null;
  const bits = bitsText === undefined ? 32 : /^\d{1,2}$/.test(bitsText) ? Number(bitsText) : Number.NaN;
  const value = ipv4(address);
  if (value === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return null;
  return { text, base: (value & mask(bits)) >>> 0, bits };
}

function coordinate(text: string, limit: number): number | null {
  if (!/^-?\d{1,3}([.,]\d+)?$/.test(text)) return null;
  const value = Number(text.replace(",", "."));
  return Math.abs(value) <= limit ? value : null;
}

/**
 * `Name Netz[,Netz…] Breite Länge`, Orte durch „;“ getrennt, z. B.
 * `Sonneberg 192.168.137.0/24 50.35 11.17; Bamberg 192.168.178.0/24 49.89 10.89`. Der Name darf Leerzeichen enthalten.
 * Fehler als Satz (für das Journal und `heypi wetter`).
 */
export function parsePlaces(value: string | undefined): Place[] {
  const places: Place[] = [];
  const seen = new Set<string>();
  for (const raw of (value ?? "").split(";")) {
    const part = raw.trim();
    if (part === "") continue;
    const tokens = part.split(/\s+/);
    if (tokens.length < 4) throw new Error(`„${part}“: erwartet „Name Netz Breite Länge“, z. B. „Bamberg 192.168.178.0/24 49.89 10.89“.`);
    const name = tokens.slice(0, -3).join(" ");
    const [networkText, latText, lonText] = tokens.slice(-3);
    if (name.length > MAX_NAME) throw new Error(`„${name.slice(0, 20)}…“ ist zu lang für einen Ortsnamen.`);
    const key = name.normalize("NFC").toLocaleLowerCase("de");
    if (seen.has(key)) throw new Error(`„${name}“ steht zweimal da.`);
    const networks = networkText.split(",").map((text) => {
      const parsed = network(text);
      if (parsed === null) throw new Error(`${name}: „${text}“ ist kein Netz wie 192.168.178.0/24.`);
      return parsed;
    });
    const lat = coordinate(latText, 90);
    const lon = coordinate(lonText, 180);
    if (lat === null || lon === null) throw new Error(`${name}: „${latText} ${lonText}“ sind keine Koordinaten wie 49.89 10.89.`);
    seen.add(key);
    places.push({ name, networks, lat, lon });
  }
  if (places.length > MAX_PLACES) throw new Error(`Höchstens ${MAX_PLACES} Orte.`);
  return places;
}

/** Der Ort, in dessen Netz die Adresse liegt (der erste passende); null: keiner. */
export function placeFor(places: readonly Place[], address: string): Place | null {
  const value = ipv4(address.replace(/^::ffff:/i, ""));
  if (value === null) return null;
  return places.find((place) => place.networks.some((net) => ((value & mask(net.bits)) >>> 0) === net.base)) ?? null;
}

/** Ort nach Namen, ohne Rücksicht auf Groß- und Kleinschreibung. */
export function findPlace(places: readonly Place[], name: string): Place | null {
  const key = name.trim().normalize("NFC").toLocaleLowerCase("de");
  return places.find((place) => place.name.normalize("NFC").toLocaleLowerCase("de") === key) ?? null;
}
