import { writeFile } from "node:fs/promises";

/** Startet den Pi neu (Knopf „Powerline und Pi“, ohne Adapter „Pi neu starten“ in der Web-App). */
export interface RebootPort {
  request(): Promise<void>;
}

/**
 * Legt einen Vermerk an. Die Einheit heypi-neustart.path sieht ihn und startet den Pi über heypi-neustart.service
 * neu – so braucht HeyPi selbst keine Administratorrechte.
 */
export class FileReboot implements RebootPort {
  constructor(private readonly path: string) {}

  async request(): Promise<void> {
    await writeFile(this.path, `${new Date().toISOString()}\n`, { mode: 0o600 });
  }
}
