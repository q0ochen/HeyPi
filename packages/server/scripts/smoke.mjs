// Rauchtest: startet den gebündelten Server mit Musik-Attrappe und einer echten iCal-Datei und prüft die wichtigsten Wege.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const bundle = fileURLToPath(new URL("../dist/heypi-server.mjs", import.meta.url));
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

  const monitor = { Authorization: `Bearer ${monitorToken}` };
  const calendar = await (await fetch(`${base}/api/kalender?von=2026-12-14&bis=2026-12-20`, { headers: monitor })).json();
  check(
    calendar.erreichbar === true && calendar.termine.some((entry) => entry.titel === "Wochentermin" && entry.beginn === "2026-12-14T09:00:00.000Z"),
    `Kalender (ical.js im Bündel): ${calendar.termine.length} Termin in KW 51 aus „${calendar.kalender[0]?.name}“`,
  );
  const declined = await (await fetch(`${base}/api/kalender?von=2026-12-07&bis=2026-12-13`, { headers: monitor })).json();
  check(declined.termine.some((entry) => entry.titel === "Abgesagt" && entry.abgesagt === true), "eigene Absage erkannt");
  const forbidden = await fetch(`${base}/api/befehl`, { method: "POST", headers: { ...monitor, "Content-Type": "application/json" }, body: JSON.stringify({ text: "Pause" }) });
  check(forbidden.status === 403, "Monitor-Schlüssel darf nicht steuern: 403");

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
  rmSync(calendarDir, { recursive: true, force: true });
}
