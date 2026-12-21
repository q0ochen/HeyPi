import { readFileSync } from "node:fs";
import { rename, writeFile } from "node:fs/promises";
import { answers, countdownLeft, readCountdown, spokenEnd, spokenLeft, type CountdownSetting } from "@heypi/core";

/** Wo der Countdown oben in HeyPi liegt; gilt für alle Geräte. */
export interface CountdownPort {
  /** Der gespeicherte Countdown, auch wenn er ausgeblendet ist; `null`: nie gestellt. */
  get(): CountdownSetting | null;
  set(setting: CountdownSetting): Promise<void>;
}

/** Nur im Speicher: für Tests und die Entwicklung (ohne Zustandsordner von systemd). */
export class MemoryCountdown implements CountdownPort {
  constructor(private setting: CountdownSetting | null = null) {}

  get(): CountdownSetting | null {
    return this.setting;
  }

  async set(setting: CountdownSetting): Promise<void> {
    this.setting = setting;
  }
}

/**
 * Eine kleine JSON-Datei im Zustandsordner des Dienstes (/var/lib/heypi/zustand/countdown.json). Gelesen wird beim ersten
 * Zugriff, geschrieben über eine Zwischendatei, damit ein Stromausfall keine halbe Datei hinterlässt; nie zwei Schreibvorgänge
 * zugleich.
 */
export class FileCountdown implements CountdownPort {
  private setting: CountdownSetting | null = null;
  private loaded = false;
  private writing: Promise<void> = Promise.resolve();

  constructor(
    private readonly path: string,
    /** Meldet eine unbrauchbare Datei (fürs Journal); der Countdown gilt dann als nie gestellt. */
    private readonly onInvalid?: (message: string) => void,
  ) {}

  get(): CountdownSetting | null {
    if (!this.loaded) {
      this.loaded = true;
      this.setting = this.load();
    }
    return this.setting;
  }

  set(setting: CountdownSetting): Promise<void> {
    const run = this.writing.then(async () => {
      const temporary = `${this.path}.neu`;
      await writeFile(temporary, `${JSON.stringify(setting)}\n`, { mode: 0o600 });
      await rename(temporary, this.path);
      this.loaded = true;
      this.setting = setting;
    });
    this.writing = run.catch(() => undefined);
    return run;
  }

  private load(): CountdownSetting | null {
    let text: string;
    try {
      text = readFileSync(this.path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") this.onInvalid?.(`Countdown nicht lesbar: ${(error as Error).message}`);
      return null;
    }
    let setting: CountdownSetting | null;
    try {
      setting = readCountdown(JSON.parse(text));
    } catch {
      setting = null;
    }
    if (setting === null) this.onInvalid?.("Countdown-Datei ist unbrauchbar; der Countdown gilt als nicht gestellt.");
    return setting;
  }
}

/** Wie lange noch, als Satz zum Vorlesen: „Noch 335 Stunden, also … – bis Montag, 4. Januar, 12:00 Uhr.“ */
export function describeCountdown(setting: CountdownSetting, nowMs: number, timeZone: string): string {
  const end = Date.parse(setting.ende);
  const left = countdownLeft(end, nowMs);
  return left.over
    ? answers.countdownOver(setting.titel, spokenEnd(end, nowMs, timeZone))
    : answers.countdownLeft(setting.titel, spokenLeft(left), spokenEnd(end, nowMs, timeZone));
}
