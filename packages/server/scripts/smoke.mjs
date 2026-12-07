// Rauchtest: startet den gebündelten Server mit Musik-Attrappe und prüft die wichtigsten Wege.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

const bundle = fileURLToPath(new URL("../dist/heypi-server.mjs", import.meta.url));
const webDir = fileURLToPath(new URL("../../web/dist/", import.meta.url));
const token = "rauchtest-zugang-0123456789";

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
  env: { ...process.env, HEYPI_TOKEN: token, HEYPI_PORT: String(port), HEYPI_FAKE_MUSIC: "1", HEYPI_WEB_DIR: webDir, HEYPI_LOG_LEVEL: "warn" },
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

  if (existsSync(webDir)) {
    const page = await fetch(`${base}/`);
    const html = await page.text();
    check(page.ok && html.includes("<title>HeyPi</title>"), "Web-App wird ausgeliefert");
    check((page.headers.get("content-security-policy") ?? "").includes("default-src 'self'"), "Web-App mit Content-Security-Policy");
  }
  console.log("Rauchtest bestanden.");
} finally {
  child.kill("SIGTERM");
}
