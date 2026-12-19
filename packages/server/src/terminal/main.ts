// `heypi-monitor text`: der Monitor als Text im Terminal. Braucht kaum Speicher und geht auch per SSH;
// die Hauptansicht bleibt die Monitor-Seite im Browser. Fragt HeyPi wie sie: Status alle 15 s, Kalender alle 5 min.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { emitKeypressEvents, type Key } from "node:readline";
import { addDays, dayAt, isTimeZone, mondayOf, type CalendarResponse, type Day } from "@heypi/core";
import { colorMode, editWish, keyAction, parseAddress, parseArgs, USAGE, UsageError, type Access } from "./options";
import { clockTime, musicLine, renderWeek, type StatusLike } from "@heypi/core";

interface Status extends StatusLike {
  readonly version: string;
}

const STATUS_EVERY = 15_000;
const CALENDAR_EVERY = 5 * 60_000;
const IDLE_AFTER = 10 * 60_000;
const NOTE_FOR = 8_000;

class RequestError extends Error {
  override readonly name = "RequestError";
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function addressFile(): string {
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "heypi", "monitor-adresse");
}

/** Adresse und Monitor-Schlüssel – aus der Datei von `sudo heypi monitor an` (für Tests: HEYPI_MONITOR_ADRESSE). */
function readAccess(): Access {
  let text = process.env.HEYPI_MONITOR_ADRESSE ?? "";
  if (text === "") {
    try {
      text = readFileSync(addressFile(), "utf8");
    } catch {
      throw new UsageError("Die Text-Ansicht ist noch nicht eingerichtet: sudo heypi monitor an");
    }
  }
  const access = parseAddress(text);
  if (access === null) throw new UsageError(`${addressFile()} ist unvollständig – neu anlegen mit: sudo heypi monitor an`);
  return access;
}

function localZone(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return isTimeZone(zone) ? zone : "Europe/Berlin";
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function call<T>(access: Access, path: string, options: { readonly body?: unknown; readonly timeoutMs?: number } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(new URL(path, access.base), {
      method: options.body === undefined ? "GET" : "POST",
      headers: {
        Authorization: `Bearer ${access.token}`,
        ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
    });
  } catch {
    throw new RequestError(0, "HeyPi antwortet gerade nicht.");
  }
  const body = (await response.json().catch(() => null)) as { antwort?: unknown } | null;
  if (response.status === 401 || response.status === 403) {
    throw new RequestError(response.status, "Der Monitor-Schlüssel gilt nicht (mehr) – neu: sudo heypi monitor an");
  }
  if (!response.ok || body === null) {
    throw new RequestError(response.status, typeof body?.antwort === "string" ? body.antwort : `HeyPi meldet Fehler ${response.status}.`);
  }
  return body as T;
}

function calendarPath(monday: Day, fresh: boolean): string {
  return `/api/kalender?von=${monday}&bis=${addDays(monday, 6)}${fresh ? "&neu=ja" : ""}`;
}

/** `--einmal` oder ohne Terminal: die Woche einmal ausgeben. */
async function runOnce(access: Access, week: Day | null): Promise<number> {
  const nowMs = Date.now();
  const zone = localZone();
  const monday = mondayOf(week ?? dayAt(nowMs, zone));
  const [calendar, status] = await Promise.allSettled([
    call<CalendarResponse>(access, calendarPath(monday, false), { timeoutMs: 60_000 }),
    call<Status>(access, "/api/status?lautstaerke=nein"),
  ]);
  if (calendar.status === "rejected") {
    console.error(message(calendar.reason));
    return 1;
  }
  const tty = process.stdout.isTTY === true;
  const { lines } = renderWeek({
    monday,
    calendar: calendar.value,
    music: status.status === "fulfilled" ? musicLine(status.value) : message(status.reason),
    note: null,
    prompt: null,
    nowMs,
    zone: calendar.value.zeitzone,
    width: tty ? (process.stdout.columns || 80) - 1 : Number(process.env.COLUMNS) || 80,
    height: null,
    offset: null,
    color: colorMode(process.env, tty),
    interactive: false,
  });
  process.stdout.write(`${lines.join("\n")}\n`);
  return 0;
}

/** Im Terminal: Vollbild (eigener Bildschirm wie bei less oder top), Tasten, regelmäßig neu. */
async function runInteractive(first: Access, week: Day | null): Promise<void> {
  const input = process.stdin;
  const output = process.stdout;
  const color = colorMode(process.env, true);
  let access = first;
  let zone = localZone();
  let monday = mondayOf(week ?? dayAt(Date.now(), zone));
  let calendar: CalendarResponse | null = null;
  let calendarWeek: Day | null = null;
  let calendarError: string | null = null;
  let calendarRequest = 0;
  let loading = false;
  let status: Status | null = null;
  let statusError: string | null = null;
  let firstVersion: string | null = null;
  let updated: string | null = null;
  let note: { readonly text: string; readonly until: number } | null = null;
  let wish: string | null = null;
  let offset: number | null = null;
  let shownOffset = 0;
  let lastInput = Date.now();
  let lastFrame = "";
  let closed = false;
  const intervals: NodeJS.Timeout[] = [];
  let minuteTimer: NodeJS.Timeout | undefined;

  function currentNote(): string | null {
    if (note !== null && note.until > Date.now()) return note.text;
    if (loading && calendarWeek !== monday) return "Lade den Kalender …";
    if (calendarError !== null) return `Kalender: ${calendarError}`;
    if (updated !== null) return `HeyPi ${updated} ist eingespielt – mit q beenden und neu öffnen.`;
    return null;
  }

  function draw(): void {
    if (closed) return;
    const rendered = renderWeek({
      monday,
      calendar,
      music: statusError ?? musicLine(status),
      note: currentNote(),
      prompt: wish,
      nowMs: Date.now(),
      zone,
      // Eine Spalte Rand: Manche Terminals brechen sonst nach dem letzten Zeichen der Zeile um.
      width: Math.max(20, (output.columns || 80) - 1),
      height: Math.max(5, output.rows || 24),
      offset,
      color,
      interactive: true,
    });
    shownOffset = rendered.offset;
    const frame = `\u001b[H${rendered.lines.join("\u001b[K\r\n")}\u001b[K\u001b[J`;
    if (frame === lastFrame) return;
    lastFrame = frame;
    output.write(frame);
  }

  function showNote(text: string): void {
    note = { text, until: Date.now() + NOTE_FOR };
    draw();
    setTimeout(draw, NOTE_FOR + 50).unref();
  }

  /** Nach `sudo heypi neuer-schluessel monitor` steht ein neuer Schlüssel in der Datei. */
  function renewAccess(error: unknown): void {
    if (!(error instanceof RequestError) || error.status !== 401) return;
    try {
      access = readAccess();
    } catch {
      // bleibt beim alten; die Meldung steht schon da
    }
  }

  async function loadStatus(): Promise<void> {
    try {
      const next = await call<Status>(access, "/api/status?lautstaerke=nein");
      status = next;
      statusError = null;
      firstVersion ??= next.version;
      updated = next.version === firstVersion ? null : next.version;
    } catch (error) {
      statusError = message(error);
      renewAccess(error);
    }
    draw();
  }

  async function loadCalendar(fresh = false): Promise<void> {
    const request = ++calendarRequest;
    const week = monday;
    loading = true;
    if (fresh) showNote("Lade den Kalender neu …");
    else draw();
    try {
      const next = await call<CalendarResponse>(access, calendarPath(week, fresh), { timeoutMs: 60_000 });
      if (request !== calendarRequest) return;
      calendar = next;
      calendarWeek = week;
      calendarError = null;
      zone = next.zeitzone;
      if (fresh) showNote(next.stand === null ? "Kalender neu geladen." : `Kalender neu geladen, Stand ${clockTime(Date.parse(next.stand), zone)}.`);
    } catch (error) {
      if (request !== calendarRequest) return;
      calendarError = message(error);
      renewAccess(error);
    } finally {
      if (request === calendarRequest) {
        loading = false;
        draw();
      }
    }
  }

  async function command(candidates: readonly string[]): Promise<void> {
    try {
      const result = await call<{ readonly antwort: string }>(access, "/api/befehl", { body: { kandidaten: candidates }, timeoutMs: 30_000 });
      showNote(result.antwort);
    } catch (error) {
      showNote(message(error));
    }
    await loadStatus();
  }

  function showWeek(next: Day): void {
    offset = null;
    if (next === monday) {
      draw();
      return;
    }
    monday = next;
    void loadCalendar();
  }

  function onKey(text: string | undefined, key: Key | undefined): void {
    lastInput = Date.now();
    if (wish !== null) {
      const edit = editWish(wish, text, key);
      const query = edit.text.trim();
      wish = edit.done === null ? edit.text : null;
      if (edit.done === "send" && query !== "") {
        // Wie am Browser-Monitor: „Norah Jones“ allein reicht.
        showNote(`Suche „${query}“ …`);
        void command([query, `spiel ${query}`]);
      } else draw();
      return;
    }
    const action = keyAction(text, key);
    switch (action.kind) {
      case "quit":
        stop(0);
        return;
      case "week":
        showWeek(addDays(monday, 7 * action.step));
        return;
      case "today":
        showWeek(mondayOf(dayAt(Date.now(), zone)));
        return;
      case "scroll":
        offset = Math.max(0, shownOffset + action.step);
        draw();
        return;
      case "refresh":
        void loadCalendar(true);
        return;
      case "pause":
        void command([status?.musik.zustand === "playing" ? "Pause" : "weiter"]);
        return;
      case "next":
        void command(["nächstes Lied"]);
        return;
      case "wish":
        wish = "";
        draw();
        return;
      case "none":
        return;
    }
  }

  /** Jede Minute: Uhr und Jetzt-Linie; nach 10 min ohne Taste zurück zur laufenden Woche. */
  function minute(): void {
    if (Date.now() - lastInput >= IDLE_AFTER) {
      wish = null;
      showWeek(mondayOf(dayAt(Date.now(), zone)));
    }
    draw();
    minuteTimer = setTimeout(minute, 60_000 - (Date.now() % 60_000) + 20);
  }

  /** Terminal so zurücklassen, wie es war: alter Bildschirm, Schreibmarke an, normale Eingabe. */
  function stop(code: number, problem?: unknown): void {
    if (!closed) {
      closed = true;
      for (const timer of intervals) clearInterval(timer);
      clearTimeout(minuteTimer);
      try {
        input.setRawMode(false);
        output.write("\u001b[?7h\u001b[?25h\u001b[?1049l\u001b[23;0t");
      } catch {
        // Terminal schon weg (SSH getrennt)
      }
    }
    if (problem !== undefined) console.error(`Fehler: ${message(problem)}`);
    process.exit(code);
  }

  for (const signal of ["SIGTERM", "SIGHUP", "SIGINT"] as const) process.on(signal, () => stop(0));
  process.on("uncaughtException", (error) => stop(1, error));
  output.on("error", () => stop(1));
  emitKeypressEvents(input);
  input.setRawMode(true);
  input.on("keypress", onKey);
  input.resume();
  // Fenstertitel merken und setzen, eigener Bildschirm, Schreibmarke aus, kein Zeilenumbruch am Rand.
  output.write("\u001b[22;0t\u001b]0;HeyPi-Monitor\u0007\u001b[?1049h\u001b[?25l\u001b[?7l");
  output.on("resize", () => {
    lastFrame = "";
    draw();
  });
  draw();
  await Promise.all([loadStatus(), loadCalendar()]);
  intervals.push(
    setInterval(() => void loadStatus(), STATUS_EVERY),
    setInterval(() => void loadCalendar(), CALENDAR_EVERY),
  );
  minuteTimer = setTimeout(minute, 60_000 - (Date.now() % 60_000) + 20);
}

/** Bei einem Fehler am Anfang: Meldung stehen lassen, bis eine Taste kommt – sonst schließt sich ein Fenster aus dem Startmenü sofort. */
function waitForKey(): Promise<void> {
  return new Promise((resolve) => {
    process.stdout.write("Fenster schließen: beliebige Taste\n");
    process.stdin.setRawMode(true);
    process.stdin.once("data", () => {
      process.stdin.setRawMode(false);
      resolve();
    });
    process.stdin.resume();
  });
}

async function main(): Promise<number> {
  const interactiveTerminal = process.stdin.isTTY === true && process.stdout.isTTY === true;
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      console.log(USAGE);
      return 0;
    }
    const access = readAccess();
    if (options.once || !interactiveTerminal) return await runOnce(access, options.week);
    await runInteractive(access, options.week);
    return -1;
  } catch (error) {
    console.error(error instanceof UsageError ? error.message : `Fehler: ${message(error)}`);
    if (interactiveTerminal && !process.argv.includes("--einmal")) await waitForKey();
    return 1;
  }
}

const code = await main();
// -1: läuft weiter, bis q, Strg+C oder das Terminal zugeht.
if (code >= 0) process.exit(code);
