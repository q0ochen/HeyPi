# HeyPi – Arbeitsauftrag für Claude

Dieses Dokument ist der Startprompt für jede Sitzung an HeyPi (Chat im Claude-Projekt „Digitalisierungen“ oder Claude Code). Es beschreibt Ziel, Entscheidungen, Aufbau und Arbeitsweise. Bei Widerspruch zu älteren Notizen gilt dieses Dokument. Architekturbild: Whiteboard „HeyPi – Architektur“ im Projekt.

## Ziel

- Sprachsteuerung für den Raspberry Pi „1337-Pi“ in Sonneberg. Erste Funktion: „Hey Pi, spiel Musik von …“ auf den Lautsprechern des Monitors am Pi. Danach die Bosch-Thermostate in Sonneberg.
- Bedienung ohne neue App: Siri-Kurzbefehl auf dem iPhone, Web-App im Browser (Laptop, iPhone), später Claude über MCP, vielleicht ein Mikrofon am Pi.
- Alles kostenlos: keine kostenpflichtigen Dienste, keine Bezahl-APIs, keine Testzugänge.
- Open Source: `q0ochen/HeyPi`, Lizenz CC0-1.0 wie Drink With Me.

## Entscheidungen (Dezember 2026)

| Thema | Gewählt | Verworfen, weil … |
|---|---|---|
| Musikquelle | Florians Apple-Music-Abo über **Music Assistant** (Container auf dem Pi) | MusicKit: Entwicklerkonto 99 €/Jahr · Amazon Music: Web-API nur für freigeschaltete Partner |
| Container | **Podman** mit Quadlet (Dienst `music-assistant`) | Docker: eigener Dauer-Dienst und eigene Firewall-Regeln auf dem Pi, kein Gewinn für einen einzigen Container |
| Ausgabe | squeezelite auf dem Pi → Klinke → Monitor-Lautsprecher (Monitor schläft nie) | – |
| Spracherkennung | auf dem Gerät in der Hand (Siri-Diktat, Web Speech API); der Pi bekommt nur Text | Whisper auf dem Pi: langsam, heizt das geschlossene Gehäuse auf |
| Verstehen | feste deutsche Satzmuster + unscharfer Abgleich (Kölner Phonetik, Jaro-Winkler) aus Drink With Me | Claude-API: kostet Geld |
| Zentrale | eigene App HeyPi | Home Assistant: dritte Zentrale neben Fritzbox und Apple Home |
| Erreichbarkeit | nur aus beiden Heimnetzen (LAN-LAN-Kopplung) und per VPN, keine Portfreigabe | – |
| Claude | später über MCP; die Befehle sind so geschnitten, dass ein MCP-Endpunkt sie nur umhüllt | Custom Connector braucht Erreichbarkeit aus dem Internet |
| Bamberg | bleibt Apple Home (Siri, Szenen am Apple TV); HeyPi steuert dort vorerst nichts | eigene tvOS-App: 99 €/Jahr |
| Antworten | kurze ganze Sätze, Zahlen als Ziffern („Lautstärke 30 Prozent.“) – Siri und Browser lesen Ziffern richtig vor | ausgeschriebene Zahlen: schwerer zu testen, kein Gewinn |

## Umgebung: der Pi

- Raspberry Pi 4 (8 GB), Raspberry Pi OS 13 (Trixie, 64 Bit, Desktop mit labwc und PipeWire), Benutzer `q0ochen`, Rechnername `1337-pi`, feste Adresse 192.168.137.42 im Sonneberger Netz.
- Läuft schon: CUPS/AirPrint, nginx mit Let's-Encrypt-Zertifikat für `pi.e-ip.eu` und `*.pi.e-ip.eu` (`/etc/acme-certs/pi.e-ip.eu/`), Radicale (`kontakte.pi.e-ip.eu`), gmx2gmail. `*.pi.e-ip.eu` zeigt auf 192.168.137.42; jeder neue Name braucht in der Fritzbox eine DNS-Rebind-Ausnahme.
- Node aus Debian (Trixie: Node 20). Darum bündelt der Bau den Server für `node20`, und auf dem Pi wird nichts kompiliert.
- Grenzen: geschlossenes Gehäuse, unter Dauerlast 83 °C → keine schwere Rechenlast. sudo nur im Terminal, in dem Florian das Passwort eingibt. Claude hat auf dem Pi höchstens einen SSH-Schlüssel ohne Administratorrecht.
- Regel: Änderungen am Pi immer nur aus einer Sitzung gleichzeitig. „Internetstabilität“ läuft (Stand 07.12.2026).
- In Sonneberg steht ein Chromecast; der Player-Anbieter Chromecast bleibt deshalb in Music Assistant an. AirPlay braucht Florian dort nicht.

## Aufbau

npm-Workspaces, TypeScript strict, Bezeichner englisch, Oberfläche/Antworten/Dokumentation deutsch.

- `packages/core` – Sprachlogik ohne Ein- und Ausgabe.
  - `parse.ts`: Weckwort weg („Hey Pi“, „Pi“, „HP“ …), Füllwörter weg („bitte“, „mal“), Umformulierungen („kannst du … spielen“, „ich will … hören“, „mach … an“, „leg … auf“), dann Satzmuster → `Command`. `understand(kandidaten)` nimmt den ersten verständlichen Kandidaten.
  - `rank.ts`: bewertet Suchtreffer gegen das Gesagte (Lesarten „Titel von Künstler“, Zusätze wie „(Remastered)“ und Artikel werden übergangen). Ab 0,82 gilt ein Treffer als sicher; sonst nimmt HeyPi den besten.
  - `answers.ts`: alle Antwortsätze an einer Stelle.
  - `text/`: Normalisierung, Kölner Phonetik, Jaro-Winkler (aus Drink With Me, CC0), Zahlwörter.
- `packages/server` – Fastify auf 127.0.0.1:8930 hinter nginx (`https://hey.pi.e-ip.eu`).
  - `music/port.ts`: `MusicPort` und Fehlerarten. `music/musicAssistant.ts`: Adapter für die HTTP-Schnittstelle von Music Assistant (`POST /api`, Befehle in `MA_COMMANDS`, Lautsprecher per Name). `music/fake.ts`: Attrappe mit kleinem Katalog.
  - `handler.ts`: führt einen `Command` aus und formuliert die Antwort; Fehler der Musikquelle werden zu Sätzen.
  - `app.ts`: Routen, Zugangsschlüssel, Sicherheitskopfzeilen, Auslieferung der Web-App. `main.ts`: Start, Konfiguration aus der Umgebung (`config.ts`).
  - `scripts/build.mjs` bündelt alles in `dist/heypi-server.mjs` (+ `THIRD-PARTY-LICENSES.txt`), `scripts/smoke.mjs` prüft das Bündel.
- `packages/web` – PWA (Vite + Preact): großer Mikrofon-Knopf (Web Speech API, de-DE, 5 Kandidaten), Textfeld, Schnellwahl, Statuszeile, Vorlesen. `platform/recognition.ts` und `platform/speech.ts` stammen aus Drink With Me. Playwright-Tests in `e2e/` laufen gegen das Server-Bündel mit Attrappe.
- Später: `HeatingPort` mit Adapter für den Bosch Smart Home Controller II.

## Schnittstelle

- `POST /api/befehl` mit `{ "text": "…" }` (Siri) oder `{ "kandidaten": ["…", …] }` (Web-App) → `{ "verstanden", "aktion", "antwort", "erkannt", "gespielt"? }`. Auch Fehler (401, 400) tragen eine vorlesbare `antwort`.
- `GET /api/status` → `{ "version", "musik": { "erreichbar", "zustand", "titel", "kuenstler", "lautstaerke", "fehler"? } }`.
- `GET /api/gesund` → `{ "ok": true, "version" }` (ohne Schlüssel).
- Zugang: `Authorization: Bearer <HEYPI_TOKEN>`. Konfiguration in `/etc/heypi/heypi.env`: `HEYPI_TOKEN`, `HEYPI_PORT` (8930), `MA_URL` (`http://127.0.0.1:8095`), `MA_TOKEN` (langlebiger Schlüssel aus Music Assistant), `MA_PLAYER` („1337-Pi“), `HEYPI_LOG_LEVEL`.

## Befehle in Version 1

„spiel Musik von Norah Jones“, „spiel das Album …“, „spiel meine Playlist …“, „spiel Radio Bayern 3“, „spiel …“ (sucht Künstler, Album, Titel, Playlist, Sender), „Pause“, „weiter“, „nächstes Lied“, „zurück“, „lauter“, „leiser“, „Lautstärke 30 Prozent“, „was läuft gerade?“, „stopp“, „Hilfe“. Bei mehreren Erkennungs-Kandidaten gilt der erste verständliche.

## Qualität

- `npm run check` (Typen, Lint, Vitest, Bau, Rauchtest, Playwright mit Google Chrome) muss vor jedem Push grün sein; dazu `shellcheck` für die Skripte in `deploy/`. GitHub Actions prüft jeden Push.
- Releases: Claude erhöht die Version in allen `package.json`, schiebt nach `main` und gibt Florian den Link `https://github.com/q0ochen/HeyPi/releases/new?tag=v<Version>&target=main`; Florian veröffentlicht mit einem Klick, GitHub Actions hängt nach etwa zwei Minuten Archiv und Prüfsumme an (vorher liefert der Download 404). Bleibt der Lauf aus (v0.1.1 bekam keinen), startet ihn Actions → Release → „Run workflow“ mit dem Tag. (Tags kann Claude aus seiner Sitzung nicht schieben: Proxy antwortet 403.)
- Neue Satzmuster immer mit Beispielsätzen in `packages/core/test/parse.test.ts` (Umlaute, Zahlwörter, Erkennungsfehler, Weckwort davor).
- Adapter gegen Attrappen testen; Befehlsnamen von Music Assistant nur in `MA_COMMANDS` (nachschlagen unter `http://<pi>:8095/api-docs`).
- Keine Geheimnisse im Repo. Abhängigkeiten mit fester Version; `package-lock.json` mit npm 11 erzeugen (`npx npm@11 install`), weil npm 10 an Vitest 5 scheitert.

## Einrichtung und Betrieb auf dem Pi

- Release-Archiv (hängt GitHub Actions an jedes veröffentlichte Release): `server/heypi-server.mjs`, `web/`, `deploy/`, Lizenzen, Prüfsumme. Anleitung für Florian: `docs/EINRICHTUNG.md`.
- `deploy/install.sh` (Florian startet es mit sudo; wiederholbar; `pruefen` ändert nichts; `zurueck [--alles]` entfernt): Pakete `nodejs`, `podman`, `squeezelite`, ggf. `pipewire-alsa` aus Debian · HeyPi nach `/opt/heypi/releases/<Version>` mit Verweis `current`, Dienst `heypi` unter eigenem Benutzer mit Härtung und `RestartPreventExitStatus=78` · `/etc/heypi/heypi.env` (root:heypi 0640, Schlüssel wird erzeugt) · squeezelite: Systemdienst maskiert, stattdessen Benutzerdienst `heypi-squeezelite` von `q0ochen` (linger an) über PipeWire, Name „1337-Pi“ · Music Assistant 2.10.15 als Podman-Quadlet (`/etc/containers/systemd/music-assistant.container`, Netz des Hosts, Daten unter `/var/lib/heypi/music-assistant`, höchstens 1,5 Kerne und 2 GB) · nginx-Seite `hey.pi.e-ip.eu` mit den Zertifikatsdateien der vorhandenen Seite · Prüfung am Ende, bei Fehlstart zurück auf die vorige Fassung. Protokoll `/var/log/heypi/einrichtung.log`.
- Befehl `heypi` (`/usr/local/sbin/heypi`): `status`, `schluessel`, `neuer-schluessel`, `ma-schluessel` (meldet sich mit Benutzername/Passwort bei Music Assistant an, legt einen langlebigen Schlüssel an, schaltet die Anbieter Squeezelite und Radio Browser ein und Smart Fades ab), `smart-fades-aus` (mit dem gespeicherten Schlüssel), `update [Version]` (meldet verständlich, wenn das Archiv noch fehlt) (lädt das Release, prüft die Prüfsumme, ruft `install.sh` auf), `ma-update Version`, `neustart`, `protokoll`.
- Music Assistant, gelernt beim Test mit 2.10.15: Ohne Konto antwortet `/api` mit 503 „Setup required“; das erste Konto lässt sich nur in den ersten 15 Minuten nach dem Start anlegen (danach Neustart). Langlebige Schlüssel gelten ein Jahr. Der Anbieter Squeezelite ist nicht von selbst an. Smart Fades (neuronales Netz für Überblendungen, Torch) schaltet Music Assistant ab 6 GB und 4 Kernen von selbst ein; abschalten per `config/providers/save` mit `values: { enabled: false }`. Keine `--memory`-Grenze für den Container: Raspberry Pi OS hat den Speicher-Controller der cgroups oft aus, der Container startete dann nicht. Das HTTP-API liefert das Ergebnis direkt als JSON, Fehler als `{ error_code, details }` mit HTTP-Status.
- Macht Florian selbst: Konto in Music Assistant (`http://192.168.137.42:8095`), Apple-Music-Anmeldung dort (läuft nach 180 Tagen ab), `sudo heypi ma-schluessel`, DNS-Rebind-Ausnahme für `hey.pi.e-ip.eu`, Siri-Kurzbefehl (`docs/SIRI-KURZBEFEHL.md`).
- Getestet: HeyPi gegen ein echtes Music Assistant 2.10.15 mit squeezelite (Test-Anbieter statt Apple Music): spielen, Pause, weiter, nächstes, zurück, Lautstärke, Status, Fehlerfälle. `install.sh` in einem Debian-13-Behälter mit echtem apt, nginx und Zertifikat; systemd, loginctl und podman dort als Attrappen.

## Phasen

1. **Version 1 – Musik:** Web-App, Siri-Kurzbefehl, Music Assistant. *Stand 07.12.2026, 20:45 Uhr: 0.1.0 auf dem Pi eingerichtet; Music Assistant mit Konto, Apple Music, Squeezelite und Radio Browser; `heypi ma-schluessel` gelaufen, HeyPi erreicht den Lautsprecher. 0.1.1 und 0.1.2 ändern nur den Befehl `heypi` (Smart Fades aus, sauberes Aufräumen beim Update); Server und Web-App sind dieselben. GitHub Actions startet seit etwa 20 Uhr keine Läufe (Release v0.1.1 ohne Archiv, Push 65b9d8b ohne Prüfung; Einstellungen in Ordnung, keine gemeldete Störung). Übergang: `heypi` aus `main` von Hand installieren, dann `heypi smart-fades-aus`. Release v0.1.2 um 20:41 Uhr veröffentlicht, ebenfalls ohne Lauf und Archiv; die Web-App zeigt darum weiter 0.1.0. Offen: sobald Actions wieder läuft, Actions → Release → „Run workflow“ mit `v0.1.2`, dann `sudo heypi update`; erster Test per Web-App und Siri-Kurzbefehl; DNS-Rebind-Ausnahme.*
2. **Version 1.1 – Monitor** (nach der Installation von Version 1): Seite `/monitor` für den Bildschirm am Pi, im Kiosk-Chromium über den labwc-Autostart. Inhalt: Google-Kalender als Wochenansicht, unten „Läuft gerade: Titel – Künstler“. Anfang eines Monitors aus Kacheln (später Raumtemperatur, Wetter). Geklärt (ausführlich in `claude/heypi-monitor-kalender.md` im Projekt):
   - **Daten:** Googles „Privatadresse im iCal-Format“; der Server holt sie und wertet sie mit ical.js aus (Wiederholungen, EXDATE, geänderte Vorkommen, Zeitzonen; MPL-2.0, in die Drittlizenzen). `CalendarPort` mit iCal-Adapter und Attrappe (gleiches Wochenmuster mit KW im Titel). Keine Calendar-API (eigenes Cloud-Projekt), kein Abruf im Browser (CORS), keine fertige Kalender-App.
   - **Schnittstelle:** `GET /api/kalender?von=JJJJ-MM-TT&bis=JJJJ-MM-TT` (höchstens 6 Wochen) → `{ erreichbar, stand, kalender: [{ name, farbe }], termine: [{ id, titel, ort?, beginn, ende, ganztags, abgesagt, kalender }], fehler? }`. Abruf nur bei Bedarf (gilt `HEYPI_KALENDER_MINUTEN`, Standard 10), nie zwei gleichzeitig, mit Zeit- und Größenlimit; bei Fehlern den letzten Stand mit `fehler` weitergeben.
   - **Einstellungen:** `HEYPI_KALENDER_ICS` (eine oder mehrere Adressen; Reihenfolge = Farbe und Vorrang; ein Geheimnis: nie protokollieren, nie ins Repo; lokale Dateien erlaubt), `HEYPI_KALENDER_ICH` (eigene Adressen, falls die Ableitung aus der Kalender-Adresse nicht reicht), `HEYPI_ZEITZONE` (Standard `Europe/Berlin`).
   - **Regeln:** Abgelehnte Termine (eigener Teilnehmer mit `PARTSTAT=DECLINED`) durchgestrichen und blass zeigen – so markiert Florian Abgesagtes. `STATUS:CANCELLED` weglassen. Doppelte Termine (gleiche UID, gleicher Beginn) nur einmal; der zuerst eingetragene Kalender gewinnt. Nur eingetragene Kalender zeigen. Offen: ob die Privatadresse abgelehnte Termine überhaupt mitliefert – beim ersten echten Abruf prüfen.
   - **Anzeige:** eigenes Wochenraster in Preact mit eigenem Vite-Einstieg (Mo–So, Kopf „KW 50 · 7.–13. Dezember 2026“ mit Uhr, Zeile für Ganztägiges, Stundenraster füllt die Höhe ohne Scrollen, Standard 7–20 Uhr und bei Bedarf weiter, Überlappendes nebeneinander, heute hervorgehoben mit Jetzt-Linie, Vergangenes gedimmt). Blättern mit ←/→, Bild↑/↓, n/p, j/k, t/Pos1 und Klick auf den Rand; nach 10 Minuten ohne Eingabe zurück zur aktuellen Woche. Sparsam: Kalender alle 5 Minuten, Status alle 15 Sekunden, Uhr einmal pro Minute, keine Animationen; dunkel, große Schrift.
   - **Tests:** iCal-Beispiele (Wiederholung mit EXDATE und geändertem Vorkommen, abgesagtes Vorkommen, mehrtägig ganztägig, abgelehnt, UTC und TZID, Woche mit Zeitumstellung), Wochenrechnung, Anordnung; Playwright mit `timezoneId: 'Europe/Berlin'`.
   - **Noch zu entscheiden:** eigener Nur-Lese-Schlüssel für den Kiosk (nur `/api/kalender` und `/api/status`); wie der Mauszeiger verschwindet.
3. **Version 2 – Heizung:** Bosch Smart Home Controller II (lokale REST-Schnittstelle mit Client-Zertifikat; Kopplung über die Taste am Controller und das Systempasswort): Raumtemperatur setzen und abfragen, Räume per unscharfem Abgleich („stell das Wohnzimmer auf 21 Grad“), Raumtemperatur als Kachel auf dem Monitor. Der Controller braucht ein LAN-Kabel zur Fritzbox.
4. **Danach:** Claude über MCP, Mikrofon am Pi mit openWakeWord für ein echtes „Hey Pi“, weitere Lautsprecher in Music Assistant, Wetter-Kachel.

## Arbeitsweise

- Entwickelt wird im Chat des Projekts „Digitalisierungen“: Claude schreibt Code und Tests in seiner Arbeitsumgebung und schiebt nach GitHub. Commits auf Deutsch, kurz, mit Co-Autor-Zeile.
- Florian: Repo-Freigaben, sudo-Schritte auf dem Pi, Apple-ID-Anmeldung, Kurzbefehl.
- Stand halten: Whiteboard „HeyPi – Architektur“, dieses Dokument und `claude/heypi-konzept.md` im Projekt.
