import { readFileSync, statSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { readPowerlineState, type PowerlineState } from "@heypi/core";

/** Startet den Powerline-Adapter am Pi neu (Knopf „Neustart“ → „Powerline neu starten“) und sagt, wie es läuft. */
export interface PowerlinePort {
  /** Wie der letzte Neustart steht; `bereit`, wenn keiner bekannt ist. */
  state(): PowerlineState;
  /** Fordert einen Neustart an; gibt den Zeitpunkt zurück (ISO). */
  request(): Promise<string>;
}

/** Holt der Dienst den Vermerk so lange nicht ab, ist er nicht angelaufen (heypi-powerline.path aus?). */
export const PICKUP_MS = 20_000;
/** So lange läuft kein Neustart (das Programm hört nach gut vier Minuten auf); steht er danach noch auf „laeuft“, ist er abgebrochen. */
export const STALE_MS = 8 * 60_000;
/** Spielraum beim Vergleich der Uhrzeit von HeyPi mit der des Dienstes (dieselbe Uhr, aber gerundet). */
const CLOCK_SLACK_MS = 2_000;
/** Größer schreibt der Dienst seine Datei nie. */
const MAX_STATE_BYTES = 64 * 1024;

/** Adresse (MAC) wie `02:00:5E:10:00:01`; ohne Gruppenadressen und ohne die Adresse „der Adapter am Kabel“ der Adapter selbst. */
export function isAdapterAddress(value: string): boolean {
  if (!/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i.test(value)) return false;
  const normal = value.toUpperCase();
  // Bit 0 im ersten Byte: Gruppenadresse. 00:B0:52:00:00:01 hört über WLAN der Adapter an der Fritzbox – der falsche.
  return (parseInt(normal.slice(0, 2), 16) & 1) === 0 && normal !== "00:00:00:00:00:00" && normal !== "00:B0:52:00:00:01";
}

/** Der Vermerk: Zeitpunkt aus dem Inhalt, sonst seine Änderungszeit; `null`, wenn keiner liegt. */
function markedAt(file: string): number | null {
  try {
    const info = statSync(file);
    const written = Date.parse(readFileSync(file, "utf8").trim());
    return Number.isFinite(written) ? written : info.mtimeMs;
  } catch {
    return null;
  }
}

function storedState(file: string): PowerlineState | null {
  try {
    if (statSync(file).size > MAX_STATE_BYTES) return null;
    return readPowerlineState(JSON.parse(readFileSync(file, "utf8")) as unknown);
  } catch {
    return null;
  }
}

/**
 * Legt einen Vermerk an; heypi-powerline.path sieht ihn und startet heypi-powerline.service, der den Adapter neu startet und
 * in `stateFile` schreibt, wie es läuft. So braucht HeyPi selbst keine Rechte am Netz unterhalb von IP.
 */
export class FilePowerline implements PowerlinePort {
  /** Wann HeyPi zuletzt angefordert hat (seit dem Start von HeyPi). */
  private requestedAt: number | null = null;

  constructor(
    private readonly marker: string,
    private readonly stateFile: string,
    private readonly now: () => number = Date.now,
  ) {}

  state(): PowerlineState {
    const at = this.now();
    const pending = (since: number): PowerlineState => {
      const angefordert = new Date(since).toISOString();
      return at - since > PICKUP_MS ? { zustand: "nicht-gestartet", angefordert } : { zustand: "angefordert", angefordert };
    };
    const marked = markedAt(this.marker);
    if (marked !== null) return pending(marked);
    const stored = storedState(this.stateFile);
    // Der Dienst löscht den Vermerk, bevor sein Programm läuft: Bis es schreibt, steht noch der Lauf von davor in der Datei.
    if (this.requestedAt !== null && !(Date.parse(stored?.beginn ?? "") >= this.requestedAt - CLOCK_SLACK_MS)) return pending(this.requestedAt);
    if (stored === null) return { zustand: "bereit" };
    if (stored.zustand === "laeuft" && !(at - Date.parse(stored.beginn ?? "") <= STALE_MS)) {
      const { schritt: _schritt, ...rest } = stored;
      return { ...rest, zustand: "abgebrochen" };
    }
    return stored;
  }

  async request(): Promise<string> {
    const at = this.now();
    await writeFile(this.marker, `${new Date(at).toISOString()}\n`, { mode: 0o600 });
    this.requestedAt = at;
    return new Date(at).toISOString();
  }
}
