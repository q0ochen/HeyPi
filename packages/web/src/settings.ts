import { readCountdown, type CountdownSetting } from "@heypi/core";
import { parseHistory } from "./history";

/** Merkt sich Zugangsschlüssel, Vorlesen und frühere Eingaben im Browser (localStorage, falls erlaubt). */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const TOKEN_KEY = "heypi.zugang";
const SPEAK_KEY = "heypi.vorlesen";
const HISTORY_KEY = "heypi.verlauf";
const STATUS_PAGE_KEY = "heypi.statusseite";
const COUNTDOWN_KEY = "heypi.countdown";
const FOLDED_KEY = "heypi.countdown.zu";

/** localStorage kann fehlen oder gesperrt sein (privates Surfen); dann gilt nur die laufende Sitzung. */
export function browserStore(): KeyValueStore | null {
  try {
    const storage = globalThis.localStorage;
    const probe = "heypi.probe";
    storage.setItem(probe, probe);
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}

/** Liest `#token=…` aus der Adresse, z. B. aus einem Lesezeichen. */
export function tokenFromHash(hash: string): string | null {
  const token = new URLSearchParams(hash.replace(/^#/, "")).get("token")?.trim() ?? "";
  return token.length > 0 ? token : null;
}

/** Monitor und Konsole merken sich ihren eigenen Schlüssel (Monitor-Schlüssel); sonst gilt der Schlüssel der Web-App. */
export const SCREEN_TOKEN_KEY = "heypi.monitor";

/**
 * Schlüssel für eine Anzeige-Seite (Monitor, Konsole): aus `#token=…` der Adresse – dann gespeichert und aus der Adresse
 * genommen –, sonst der gespeicherte Monitor-Schlüssel, sonst der Schlüssel der Web-App.
 */
export function screenToken(store: KeyValueStore | null, place: Pick<Location, "hash" | "pathname" | "search"> = location): string | null {
  const read = (key: string): string | null => {
    try {
      return store?.getItem(key) ?? null;
    } catch {
      return null;
    }
  };
  const token = tokenFromHash(place.hash);
  if (token !== null && store !== null) {
    try {
      store.setItem(SCREEN_TOKEN_KEY, token);
      // Nach einem Neuladen gilt der gespeicherte Schlüssel; er muss nicht in der Adresse stehen bleiben.
      history.replaceState(null, "", `${place.pathname}${place.search}`);
    } catch {
      // Ohne Speicher bleibt der Schlüssel in der Adresse.
    }
  }
  return token ?? read(SCREEN_TOKEN_KEY) ?? read(TOKEN_KEY);
}

/**
 * Kommt ein neuer Link mit `#token=…`, während die Seite schon läuft (etwa per adb an die TV-App), ändert sich nur der Teil
 * hinter „#“, und der Browser lädt nicht neu: dann selbst neu laden, damit `screenToken` den Schlüssel übernimmt.
 */
export function reloadOnNewToken(target: Pick<Window, "addEventListener"> = window, place: Pick<Location, "hash" | "reload"> = location): void {
  target.addEventListener("hashchange", () => {
    if (tokenFromHash(place.hash) !== null) place.reload();
  });
}

export class Settings {
  private memoryToken: string | null = null;
  private memorySpeak = true;
  private memoryHistory: readonly string[] = [];
  private memoryStatusPage: string | null = null;
  private memoryCountdown: CountdownSetting | null = null;
  private memoryFolded = false;

  constructor(private readonly store: KeyValueStore | null) {}

  get token(): string | null {
    try {
      return this.store?.getItem(TOKEN_KEY) ?? this.memoryToken;
    } catch {
      return this.memoryToken;
    }
  }

  set token(value: string | null) {
    this.memoryToken = value;
    try {
      if (value === null) this.store?.removeItem(TOKEN_KEY);
      else this.store?.setItem(TOKEN_KEY, value);
    } catch {
      // nur für diese Sitzung
    }
  }

  get speak(): boolean {
    try {
      const stored = this.store?.getItem(SPEAK_KEY);
      return stored === null || stored === undefined ? this.memorySpeak : stored === "ja";
    } catch {
      return this.memorySpeak;
    }
  }

  set speak(value: boolean) {
    this.memorySpeak = value;
    try {
      this.store?.setItem(SPEAK_KEY, value ? "ja" : "nein");
    } catch {
      // nur für diese Sitzung
    }
  }

  /** Adresse der Statusseite. Der Pi nennt sie; gemerkt, damit die Statuszeile auch ohne ihn kommt. */
  get statusPage(): string | null {
    try {
      return this.store?.getItem(STATUS_PAGE_KEY) ?? this.memoryStatusPage;
    } catch {
      return this.memoryStatusPage;
    }
  }

  set statusPage(value: string | null) {
    this.memoryStatusPage = value;
    try {
      if (value === null) this.store?.removeItem(STATUS_PAGE_KEY);
      else this.store?.setItem(STATUS_PAGE_KEY, value);
    } catch {
      // nur für diese Sitzung
    }
  }

  /** Der Countdown, wie ihn der Pi zuletzt gemeldet hat: So steht er oben auch unterwegs ohne Verbindung zum Pi. */
  get countdown(): CountdownSetting | null {
    try {
      const stored = this.store?.getItem(COUNTDOWN_KEY);
      if (stored === null || stored === undefined) return this.memoryCountdown;
      return readCountdown(JSON.parse(stored));
    } catch {
      return this.memoryCountdown;
    }
  }

  set countdown(value: CountdownSetting | null) {
    this.memoryCountdown = value;
    try {
      if (value === null) this.store?.removeItem(COUNTDOWN_KEY);
      else this.store?.setItem(COUNTDOWN_KEY, JSON.stringify(value));
    } catch {
      // nur für diese Sitzung
    }
  }

  /** Countdown mit dem Pfeil zugeklappt – merkt sich jedes Gerät selbst. */
  get countdownFolded(): boolean {
    try {
      const stored = this.store?.getItem(FOLDED_KEY);
      return stored === null || stored === undefined ? this.memoryFolded : stored === "ja";
    } catch {
      return this.memoryFolded;
    }
  }

  set countdownFolded(value: boolean) {
    this.memoryFolded = value;
    try {
      if (value) this.store?.setItem(FOLDED_KEY, "ja");
      else this.store?.removeItem(FOLDED_KEY);
    } catch {
      // nur für diese Sitzung
    }
  }

  /** Abgeschickte Eingaben, die älteste zuerst (für ↑ und ↓ im Textfeld). */
  get history(): readonly string[] {
    try {
      const stored = this.store?.getItem(HISTORY_KEY);
      return stored === null || stored === undefined ? this.memoryHistory : parseHistory(stored);
    } catch {
      return this.memoryHistory;
    }
  }

  set history(value: readonly string[]) {
    this.memoryHistory = value;
    try {
      this.store?.setItem(HISTORY_KEY, JSON.stringify(value));
    } catch {
      // nur für diese Sitzung
    }
  }
}
