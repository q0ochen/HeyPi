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
| Musikquelle | Florians Apple-Music-Abo über **Music Assistant** (Docker auf dem Pi) | MusicKit: Entwicklerkonto 99 €/Jahr · Amazon Music: Web-API nur für freigeschaltete Partner |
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
- Regel: Änderungen am Pi immer nur aus einer Sitzung gleichzeitig. Vor HeyPi richtet Florian „Internetstabilität“ ein.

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

- `npm run check` (Typen, Lint, Vitest, Bau, Rauchtest, Playwright mit Google Chrome) muss vor jedem Push grün sein. GitHub Actions prüft jeden Push; ein Tag `v*` baut das Release.
- Neue Satzmuster immer mit Beispielsätzen in `packages/core/test/parse.test.ts` (Umlaute, Zahlwörter, Erkennungsfehler, Weckwort davor).
- Adapter gegen Attrappen testen; Befehlsnamen von Music Assistant nur in `MA_COMMANDS` (nachschlagen unter `http://<pi>:8095/api-docs`).
- Keine Geheimnisse im Repo. Abhängigkeiten mit fester Version; `package-lock.json` mit npm 11 erzeugen (`npx npm@11 install`), weil npm 10 an Vitest 5 scheitert.

## Einrichtung und Betrieb auf dem Pi (Plan)

- Release-Archiv: `server/heypi-server.mjs`, `web/`, Lizenzen. Kommt nach `/opt/heypi`.
- `install.sh` (wiederholbar, Florian startet es mit sudo): `nodejs` und `squeezelite` aus Debian (squeezelite als Benutzerdienst von `q0ochen` über PipeWire, Name „1337-Pi“), Docker mit Music Assistant (Netz des Hosts, Daten unter `/var/lib/heypi/music-assistant`), systemd-Dienst `heypi` unter eigenem Benutzer (`RestartPreventExitStatus=78` bei falscher Konfiguration), `/etc/heypi/heypi.env` (nur root und Dienst), nginx-Site `hey.pi.e-ip.eu`. `install.sh zurueck` nimmt alles zurück. `sudo heypi-update` holt das neueste Release.
- Macht Florian selbst: Apple-Music-Anmeldung im Music-Assistant-Webinterface (läuft nach 180 Tagen ab), langlebigen Schlüssel in Music Assistant anlegen, DNS-Rebind-Ausnahme für `hey.pi.e-ip.eu`, Siri-Kurzbefehl (`docs/SIRI-KURZBEFEHL.md`).

## Phasen

1. **Version 1:** Musik, Web-App, Siri-Kurzbefehl. *Stand: Code, Tests und Release-Bau fertig; `install.sh` und der erste Test auf dem Pi fehlen.*
2. **Version 2:** Bosch Smart Home Controller II (lokale REST-Schnittstelle mit Client-Zertifikat; Kopplung über die Taste am Controller und das Systempasswort): Raumtemperatur setzen und abfragen, Räume per unscharfem Abgleich („stell das Wohnzimmer auf 21 Grad“). Der Controller braucht ein LAN-Kabel zur Fritzbox.
3. **Danach:** Claude über MCP, Mikrofon am Pi mit openWakeWord für ein echtes „Hey Pi“, weitere Lautsprecher in Music Assistant.

## Arbeitsweise

- Entwickelt wird im Chat des Projekts „Digitalisierungen“: Claude schreibt Code und Tests in seiner Arbeitsumgebung und schiebt nach GitHub. Commits auf Deutsch, kurz, mit Co-Autor-Zeile.
- Florian: Repo-Freigaben, sudo-Schritte auf dem Pi, Apple-ID-Anmeldung, Kurzbefehl.
- Stand halten: Whiteboard „HeyPi – Architektur“, dieses Dokument und `claude/heypi-konzept.md` im Projekt.
