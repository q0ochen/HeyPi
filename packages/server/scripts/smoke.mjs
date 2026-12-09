// Rauchtest: startet den gebündelten Server mit Musik-Attrappe und einer echten iCal-Datei und prüft die wichtigsten Wege
// – auch den Lautstärke-Helfer und die Text-Ansicht des Monitors.
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const bundle = fileURLToPath(new URL("../dist/heypi-server.mjs", import.meta.url));
const volumeBundle = fileURLToPath(new URL("../dist/heypi-lautstaerke.mjs", import.meta.url));
const textBundle = fileURLToPath(new URL("../dist/heypi-monitor-text.mjs", import.meta.url));
const webDir = fileURLToPath(new URL("../../web/dist/", import.meta.url));
const token = "rauchtest-zugang-0123456789";
const monitorToken = "rauchtest-monitor-0123456789";

// Eine kleine Kalenderdatei: wöchentliche Serie mit Zeitzone und eine eigene Absage – prüft ical.js im Bündel.
const calendarDir = mkdtempSync(join(tmpdir(), "heypi-rauchtest-"));
const calendarFile = join(calendarDir, "kalender.ics");
writeFileSync(
  calendarFile,
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "X-WR-CALNAME:Rauchtest",
    "BEGIN:VEVENT",
    "UID:serie@rauchtest",
    "SUMMARY:Wochentermin",
    "DTSTART;TZID=Europe/Berlin:20261207T100000",
    "DTEND;TZID=Europe/Berlin:20261207T110000",
    "RRULE:FREQ=WEEKLY",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:absage@rauchtest",
    "SUMMARY:Abgesagt",
    "DTSTART:20261209T170000Z",
    "DTEND:20261209T180000Z",
    "ATTENDEE;PARTSTAT=DECLINED:mailto:rauch@example.org",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n"),
);

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function check(condition, message) {
  if (!condition) throw new Error(`Rauchtest gescheitert: ${message}`);
  console.log(`  ✓ ${message}`);
}

async function waitForServer(base, child) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (child.exitCode !== null) throw new Error(`Server beendet mit Code ${child.exitCode}`);
    try {
      const response = await fetch(`${base}/api/gesund`);
      if (response.ok) return response.json();
    } catch {
      // startet noch
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Server antwortet nicht");
}

if (!existsSync(bundle)) throw new Error(`${bundle} fehlt – zuerst npm run build`);
if (!existsSync(volumeBundle)) throw new Error(`${volumeBundle} fehlt – zuerst npm run build`);

// Lautstärke-Helfer mit einer wpctl-Attrappe (merkt sich die Lautstärke in einer Datei).
const fakeBin = join(calendarDir, "bin");
const volumeFile = join(calendarDir, "lautstaerke");
const volumeSocket = join(calendarDir, "lautstaerke.socket");
writeFileSync(volumeFile, "0.25");
writeFileSync(
  join(calendarDir, "wpctl-attrappe"),
  `#!/bin/sh\ncase "$1" in\n  get-volume) printf 'Volume: %s\\n' "$(cat '${volumeFile}')" ;;\n  set-volume) printf '%s' "$5" > '${volumeFile}' ;;\nesac\n`,
);
chmodSync(join(calendarDir, "wpctl-attrappe"), 0o755);
mkdirSync(fakeBin);
symlinkSync(join(calendarDir, "wpctl-attrappe"), join(fakeBin, "wpctl"));
const helper = spawn(process.execPath, [volumeBundle, volumeSocket], {
  env: { ...process.env, PATH: `${fakeBin}:${process.env.PATH}` },
  stdio: ["ignore", "ignore", "inherit"],
});

function viaSocket(method, body) {
  return new Promise((resolve, reject) => {
    const outgoing = request({ socketPath: volumeSocket, path: "/lautstaerke", method }, (response) => {
      let text = "";
      response.on("data", (chunk) => (text += chunk));
      response.on("end", () => resolve({ status: response.statusCode, body: text ? JSON.parse(text) : null }));
    });
    outgoing.on("error", reject);
    outgoing.end(body === undefined ? undefined : JSON.stringify(body));
  });
}
const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, [bundle], {
  env: {
    ...process.env,
    HEYPI_TOKEN: token,
    HEYPI_MONITOR_TOKEN: monitorToken,
    HEYPI_PORT: String(port),
    HEYPI_FAKE_MUSIC: "1",
    HEYPI_KALENDER_ICS: calendarFile,
    HEYPI_KALENDER_ICH: "rauch@example.org",
    HEYPI_LAUTSTAERKE_SOCKET: volumeSocket,
    HEYPI_WEB_DIR: webDir,
    HEYPI_LOG_LEVEL: "warn",
  },
  stdio: ["ignore", "inherit", "inherit"],
});

try {
  console.log(`Rauchtest gegen ${base}`);
  const health = await waitForServer(base, child);
  check(health.ok === true && /^\d+\.\d+\.\d+/.test(health.version), `/api/gesund meldet Version ${health.version}`);

  const denied = await fetch(`${base}/api/befehl`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "Pause" }) });
  check(denied.status === 401, "ohne Zugangsschlüssel: 401");

  const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const play = await fetch(`${base}/api/befehl`, { method: "POST", headers: auth, body: JSON.stringify({ text: "Hey Pi, spiel Musik von Norah Jones" }) });
  const played = await play.json();
  check(play.ok && played.verstanden === true && played.antwort === "Ich spiele Musik von Norah Jones.", `Befehl: ${played.antwort}`);

  const status = await (await fetch(`${base}/api/status`, { headers: auth })).json();
  check(status.musik.zustand === "playing" && status.musik.titel === "Don't Know Why", `Status: ${status.musik.titel} von ${status.musik.kuenstler}`);

  for (let attempt = 0; attempt < 50 && !existsSync(volumeSocket); attempt++) await new Promise((resolve) => setTimeout(resolve, 100));
  const helperState = await viaSocket("GET");
  check(helperState.status === 200 && helperState.body.prozent === 25, `Helfer heypi-lautstaerke liest die Lautstärke: ${helperState.body?.prozent} %`);
  const louder = await (await fetch(`${base}/api/befehl`, { method: "POST", headers: auth, body: JSON.stringify({ text: "lauter" }) })).json();
  check(louder.antwort === "Lautstärke 30 Prozent.", `HeyPi regelt die Lautstärke des Pi: ${louder.antwort}`);
  const withVolume = await (await fetch(`${base}/api/status`, { headers: auth })).json();
  check(withVolume.musik.lautstaerke === 30, "Status zeigt die Lautstärke des Pi");

  const monitor = { Authorization: `Bearer ${monitorToken}` };
  const calendar = await (await fetch(`${base}/api/kalender?von=2026-12-14&bis=2026-12-20`, { headers: monitor })).json();
  check(
    calendar.erreichbar === true && calendar.termine.some((entry) => entry.titel === "Wochentermin" && entry.beginn === "2026-12-14T09:00:00.000Z"),
    `Kalender (ical.js im Bündel): ${calendar.termine.length} Termin in KW 51 aus „${calendar.kalender[0]?.name}“`,
  );
  const declined = await (await fetch(`${base}/api/kalender?von=2026-12-07&bis=2026-12-13`, { headers: monitor })).json();
  check(declined.termine.some((entry) => entry.titel === "Abgesagt" && entry.abgesagt === true), "eigene Absage erkannt");
  const fromMonitor = await fetch(`${base}/api/befehl`, { method: "POST", headers: { ...monitor, "Content-Type": "application/json" }, body: JSON.stringify({ text: "Pause" }) });
  check(fromMonitor.ok && (await fromMonitor.json()).antwort === "Pause.", "Monitor-Schlüssel darf die Musik steuern");

  // Text-Ansicht (heypi-monitor text) ohne Terminal: gibt die Woche einmal aus – wie per „ssh <pi> heypi-monitor text“.
  const textView = (key, ...args) =>
    spawnSync(process.execPath, [textBundle, ...args], {
      env: { ...process.env, HEYPI_MONITOR_ADRESSE: `${base}/monitor#token=${key}`, COLUMNS: "80" },
      encoding: "utf8",
      timeout: 30_000,
    });
  const week = textView(monitorToken, "--einmal", "--woche", "2026-12-16");
  check(
    week.status === 0 && week.stdout.startsWith("KW 51 · 14.–20. Dezember 2026") && week.stdout.includes("10:00–11:00 Wochentermin"),
    "Text-Ansicht (heypi-monitor text) gibt die Woche aus",
  );
  check(!week.stdout.includes("\u001b"), "Text-Ansicht ohne Terminal: keine Steuerzeichen");
  const refused = textView("falscher-schluessel");
  check(refused.status === 1 && refused.stderr.includes("Monitor-Schlüssel gilt nicht"), "Text-Ansicht mit falschem Schlüssel: verständliche Meldung");

  if (existsSync(webDir)) {
    const page = await fetch(`${base}/`);
    const html = await page.text();
    check(page.ok && html.includes("<title>HeyPi</title>"), "Web-App wird ausgeliefert");
    check((page.headers.get("content-security-policy") ?? "").includes("default-src 'self'"), "Web-App mit Content-Security-Policy");
    const monitorPage = await fetch(`${base}/monitor`);
    check(monitorPage.ok && (await monitorPage.text()).includes("<title>HeyPi · Monitor</title>"), "Monitor-Seite wird ausgeliefert");
  }
  console.log("Rauchtest bestanden.");
} finally {
  child.kill("SIGTERM");
  helper.kill("SIGTERM");
  rmSync(calendarDir, { recursive: true, force: true });
}
