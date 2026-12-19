/*
 * Service Worker von HeyPi: merkt sich die Oberfläche der Web-App auf diesem Gerät.
 *
 * HeyPi wohnt auf dem Pi. Ist der Pi aus oder das VPN nicht an, käme sonst nur eine Fehlerseite des Browsers. So geht die Seite
 * trotzdem auf und zeigt die Statuszeile (die kommt von der Statusseite, nicht vom Pi).
 * Solange der Pi antwortet, gilt immer seine Fassung; die gemerkte kommt nur, wenn er nach 3 Sekunden noch schweigt.
 * Gemerkt wird nur die Oberfläche. Alles andere (/api/, /monitor, /konsole, die Statusseite) läuft hier unberührt durch.
 */
const CACHE = "heypi-oberflaeche";
const WAIT_MS = 3000;

/** Seite samt ihren Dateien merken – erst die Dateien, dann die Seite – und die Dateien früherer Fassungen wegräumen. */
async function remember(response) {
  const html = await response.clone().text();
  const files = new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1]));
  const cache = await caches.open(CACHE);
  const kept = new Set((await cache.keys()).map((request) => new URL(request.url).pathname));
  await cache.addAll([...files].filter((file) => !kept.has(file)));
  await cache.put("/", response);
  for (const path of kept) if (path !== "/" && !files.has(path)) await cache.delete(path);
}

const recall = async (path) => (await caches.open(CACHE)).match(path);

async function page(fresh) {
  const kept = await recall("/");
  if (kept === undefined) return fresh;
  const silence = new Promise((resolve) => setTimeout(resolve, WAIT_MS));
  // Auch ein Fehler von nginx (502, HeyPi läuft gerade nicht) zählt als Schweigen.
  const first = await Promise.race([fresh.catch(() => undefined), silence]);
  return first?.ok ? first : kept;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    fetch("/", { cache: "no-cache" })
      .then((response) => (response.ok ? remember(response) : Promise.reject(new Error(`HeyPi antwortet mit ${response.status}`))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate" && url.pathname === "/") {
    const fresh = fetch(request);
    event.waitUntil(fresh.then((response) => (response.ok ? remember(response.clone()) : undefined)).catch(() => undefined));
    event.respondWith(page(fresh));
  } else if (url.pathname.startsWith("/assets/")) {
    // Dateien mit Prüfsumme im Namen ändern sich nie.
    event.respondWith(recall(url.pathname).then((kept) => kept ?? fetch(request)));
  }
});
