# HeyPi – Arbeitsauftrag für Claude

Dieses Dokument ist der Startprompt für jede Sitzung an HeyPi (Chat im Claude-Projekt „Digitalisierungen“ oder Claude Code). Es beschreibt Ziel, Entscheidungen, Aufbau und Arbeitsweise. Bei Widerspruch zu älteren Notizen gilt dieses Dokument. Architekturbild: Whiteboard „HeyPi – Architektur“ im Projekt.

## Ziel

- Sprachsteuerung für den Raspberry Pi „1337-Pi“ in Sonneberg. Erste Funktion: „Hey Pi, spiel Musik von …“ auf den Lautsprechern des Monitors am Pi. Dazu ein Monitor mit Wochenkalender. Danach die Bosch-Thermostate in Sonneberg.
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
| Kalender | Googles „Privatadresse im iCal-Format“, der Server liest sie mit ical.js | Calendar-API: eigenes Cloud-Projekt · Abruf im Browser: CORS · fertige Kalender-Apps: siehe `claude/heypi-monitor-kalender.md` |
| Monitor-Zugang | eigener Schlüssel `HEYPI_MONITOR_TOKEN` (Routen mit `config.monitor`: Kalender, Status, Befehle), getrennt erneuerbar; steht in einer Datei des Desktop-Benutzers. Florian (08.12.): Der Monitor soll Musik steuern (Pause/Weiter, Nächstes, Musikwunsch als Text), Lautstärke und Mikrofon braucht er nicht | Nur-Lese-Schlüssel (erste Fassung): Florian will am Monitor steuern |
| Lautstärke | die des ganzen Pi (PipeWire-Standardausgang über `wpctl`) über den Helfer `heypi-lautstaerke`: Systemdienst als Desktop-Benutzer mit Gruppe heypi, Unix-Steckdose `/run/heypi-lautstaerke/socket` (0660), kann nur lesen und setzen; Music Assistant spielt immer mit 100 % (HeyPi stellt das bei „spiel …“ und „weiter“ sicher) | Lautstärke in Music Assistant: weicht vom Desktop-Regler ab · HeyPi als Desktop-Benutzer: verliert die Abschottung · PipeWire per TCP: öffnet den ganzen Ton für alle Prozesse |
| Kiosk | Chromium `--kiosk` mit eigenem Profil, gestartet über XDG-Autostart (`~/.config/autostart`), Adresse `http://127.0.0.1:8930/monitor` | labwc-`autostart`: ersetzt je nach Einstellung die Datei des Systems (Leiste weg) · über nginx: hängt an DNS und Zertifikat |
| Mauszeiger | per CSS nach 3 s ohne Bewegung ausgeblendet | unclutter: geht unter Wayland nicht |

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
  - `calendar/`: Kalendertage („JJJJ-MM-TT“, Wochen ab Montag, ISO-KW, Kopf „KW 50 · 7.–13. Dezember 2026“), Zeitzonen über `Intl` (Wanduhr ↔ Zeitpunkt, Lücke im Frühjahr → Zeit danach), Typen der Kalender-Antwort. Geteilt von Server und Monitor.
- `packages/server` – Fastify auf 127.0.0.1:8930 hinter nginx (`https://hey.pi.e-ip.eu`).
  - `music/port.ts`: `MusicPort` und Fehlerarten. `music/musicAssistant.ts`: Adapter für die HTTP-Schnittstelle von Music Assistant (`POST /api`, Befehle in `MA_COMMANDS`, Lautsprecher per Name). `music/fake.ts`: Attrappe mit kleinem Katalog.
  - `calendar/port.ts`: `CalendarPort`, Farben, `NoCalendar`. `calendar/load.ts`: holt https-Adressen (auch webcal) und Dateien mit Zeit- (20 s) und Größenlimit (30 MB); Fehlermeldungen nennen nie die Adresse. `calendar/ical.ts`: liest mit ical.js (Ausnahmen je UID ausdrücklich übergeben, sonst O(n²); fehlende VTIMEZONE gemerkt, sonst O(n²); Einzeltermine, die über 400 Tage vorbei sind, fliegen vor dem Aufbau heraus), klappt nur den angefragten Bereich auf (Näherung über die Wanduhr, 2 Tage Spielraum, höchstens 50 000 Schritte je Serie), erkennt eigene Absagen, lässt `STATUS:CANCELLED` weg, führt doppelte Termine zusammen (erster Kalender gewinnt); `IcalCalendar` holt bei Bedarf (gilt 10 min, nach Fehler 1 min), nie zwei Abrufe gleichzeitig, bei Fehlern der letzte Stand mit `fehler`, aufgeklappte Bereiche bis zum nächsten Abruf gemerkt. `calendar/fake.ts`: Attrappe, jede Woche dasselbe Muster mit KW im Titel.
  - `volume/`: `VolumePort` (`PlayerVolume` = Music Assistant, `FakeVolume`), `system.ts` spricht HTTP über die Unix-Steckdose mit dem Helfer, `helper.ts` ist der Helfer selbst (eigenes Bündel `dist/heypi-lautstaerke.mjs`, nur Node: `wpctl get-volume/set-volume -l 1.0/set-mute @DEFAULT_AUDIO_SINK@`, kubische Skala wie der Desktop-Regler; `GET`/`PUT /lautstaerke`; Setzen hebt Stummschaltung auf; stumm zählt im Status als 0).
  - `handler.ts`: führt einen `Command` aus und formuliert die Antwort; Fehler der Musikquelle und der Lautstärke werden zu Sätzen.
  - `app.ts`: Routen, Zugangsschlüssel (Routen mit `config.monitor` dürfen auch mit dem Monitor-Schlüssel, sonst 403), Sicherheitskopfzeilen, Auslieferung der Web-App und von `/monitor`; der Status zeigt mit Helfer die Lautstärke des Pi. `main.ts`: Start, Konfiguration aus der Umgebung (`config.ts`).
  - `scripts/build.mjs` bündelt `dist/heypi-server.mjs` (+ `THIRD-PARTY-LICENSES.txt` mit Quelle je Paket, wegen der MPL-2.0 von ical.js) und `dist/heypi-lautstaerke.mjs`; `scripts/smoke.mjs` prüft beide (Helfer mit wpctl-Attrappe).
- `packages/web` – PWA (Vite + Preact): großer Mikrofon-Knopf (Web Speech API, de-DE, 5 Kandidaten), Textfeld, Schnellwahl, Statuszeile, Vorlesen, Knopf „Schlüssel für Siri kopieren“ (legt `Bearer …` in die Zwischenablage; geht das nicht, Feld zum Abschreiben). `platform/recognition.ts` und `platform/speech.ts` stammen aus Drink With Me. Playwright-Tests in `e2e/` laufen gegen das Server-Bündel mit Attrappen.
  - Monitor: eigener Vite-Einstieg `monitor.html` → `src/monitor/` (`main.tsx` Schlüssel aus `#token=` in `heypi.monitor`, sonst `heypi.zugang`; `Monitor.tsx` Seite mit Fußzeile: was läuft oder die Antwort (8 s), Musikwunsch – schickt `[text, "spiel " + text]`, damit „Norah Jones“ allein reicht –, Pause/Weiter, Nächstes; Leertaste = Pause/Weiter, Enter oder / = ins Feld, im Feld keine Blätter-Tasten; `week.ts` rechnet die Woche in Spalten, Minuten und Zeilen; `layout.ts` Überlappungen nebeneinander, Ganztägiges gestapelt; `monitor.css` dunkel, ohne Animationen, Stile als Objekte wegen der CSP). Lädt sich nach einem Update auf dem Pi selbst neu (Version aus `/api/status`).
- Später: `HeatingPort` mit Adapter für den Bosch Smart Home Controller II.

## Schnittstelle

- `POST /api/befehl` mit `{ "text": "…" }` (Siri) oder `{ "kandidaten": ["…", …] }` (Web-App) → `{ "verstanden", "aktion", "antwort", "erkannt", "gespielt"? }`. Auch Fehler (401, 400) tragen eine vorlesbare `antwort`.
- `GET /api/status` → `{ "version", "musik": { "erreichbar", "zustand", "titel", "kuenstler", "lautstaerke", "fehler"? } }`.
- `GET /api/gesund` → `{ "ok": true, "version" }` (ohne Schlüssel).
- `GET /api/kalender?von=JJJJ-MM-TT&bis=JJJJ-MM-TT` (`bis` einschließlich, höchstens 42 Tage) → `{ erreichbar, stand, zeitzone, kalender: [{ name, farbe }], termine: [{ id, titel, ort?, beginn, ende, ganztags, abgesagt, kalender }], fehler? }`; ganztags `beginn`/`ende` als Tage (Ende ausschließend), sonst ISO in UTC; `kalender` ist der Index.
- `GET /monitor` liefert die Monitor-Seite (ohne Schlüssel; die Daten brauchen ihn).
- Zugang: `Authorization: Bearer <HEYPI_TOKEN>` (Monitor: `HEYPI_MONITOR_TOKEN`). Konfiguration in `/etc/heypi/heypi.env`: `HEYPI_TOKEN`, `HEYPI_MONITOR_TOKEN`, `HEYPI_PORT` (8930), `MA_URL` (`http://127.0.0.1:8095`), `MA_TOKEN` (langlebiger Schlüssel aus Music Assistant), `MA_PLAYER` („1337-Pi“), `HEYPI_LOG_LEVEL`, `HEYPI_KALENDER_ICS` (geheim: nie protokollieren, nie ins Repo, nie in den Chat), `HEYPI_KALENDER_ICH`, `HEYPI_KALENDER_MINUTEN` (10), `HEYPI_ZEITZONE` (`Europe/Berlin`), `HEYPI_LAUTSTAERKE_SOCKET` (`/run/heypi-lautstaerke/socket`; leer: Lautstärke in Music Assistant). Entwicklung: `HEYPI_FAKE_MUSIC`, `HEYPI_FAKE_KALENDER`.

## Befehle in Version 1

„spiel Musik von Norah Jones“, „spiel das Album …“, „spiel meine Playlist …“, „spiel Radio Bayern 3“, „spiel …“ (sucht Künstler, Album, Titel, Playlist, Sender), „Pause“, „weiter“, „nächstes Lied“, „zurück“, „lauter“, „leiser“, „Lautstärke 30 Prozent“, „was läuft gerade?“, „stopp“, „Hilfe“. Bei mehreren Erkennungs-Kandidaten gilt der erste verständliche.

## Qualität

- `npm run check` (Typen, Lint, Vitest, Bau, Rauchtest mit echter iCal-Datei, Playwright mit Google Chrome) muss vor jedem Push grün sein; dazu `shellcheck` für die Skripte in `deploy/` (auch `heypi-kiosk`). GitHub Actions prüft jeden Push.
- Releases: Claude erhöht die Version in allen `package.json`, schiebt nach `main` und gibt Florian den Link `https://github.com/q0ochen/HeyPi/releases/new?tag=v<Version>&target=main`; Florian veröffentlicht mit einem Klick, GitHub Actions hängt nach etwa zwei Minuten Archiv und Prüfsumme an (vorher liefert der Download 404). Bleibt der Lauf aus (v0.1.1 bekam keinen), startet ihn Actions → Release → „Run workflow“ mit dem Tag. (Tags kann Claude aus seiner Sitzung nicht schieben: Proxy antwortet 403.)
- Neue Satzmuster immer mit Beispielsätzen in `packages/core/test/parse.test.ts` (Umlaute, Zahlwörter, Erkennungsfehler, Weckwort davor).
- Adapter gegen Attrappen testen; Befehlsnamen von Music Assistant nur in `MA_COMMANDS` (nachschlagen unter `http://<pi>:8095/api-docs`).
- Keine Geheimnisse im Repo. Abhängigkeiten mit fester Version; `package-lock.json` mit npm 11 erzeugen (`npx npm@11 install`), weil npm 10 an Vitest 5 scheitert.

## Einrichtung und Betrieb auf dem Pi

- Release-Archiv (hängt GitHub Actions an jedes veröffentlichte Release): `server/heypi-server.mjs`, `web/`, `deploy/`, Lizenzen, Prüfsumme. Anleitung für Florian: `docs/EINRICHTUNG.md`.
- `deploy/install.sh` (Florian startet es mit sudo; wiederholbar; `pruefen` ändert nichts; `zurueck [--alles]` entfernt): Pakete `nodejs`, `podman`, `squeezelite`, ggf. `pipewire-alsa` aus Debian · HeyPi nach `/opt/heypi/releases/<Version>` mit Verweis `current`, Dienst `heypi` unter eigenem Benutzer mit Härtung, höchstens 50 % CPU und 512 MB, `RestartPreventExitStatus=78` · `/etc/heypi/heypi.env` (root:heypi 0640, Schlüssel und Monitor-Schlüssel werden erzeugt; fehlt der Monitor-Schlüssel in einer alten Datei, kommt er dazu) · squeezelite: Systemdienst maskiert, stattdessen Benutzerdienst `heypi-squeezelite` von `q0ochen` (linger an) über PipeWire, Name „1337-Pi“ · Helfer `heypi-lautstaerke` (Systemdienst als `q0ochen`, Gruppe heypi, `XDG_RUNTIME_DIR=/run/user/<uid>`, `ProtectHome=read-only`, nur AF_UNIX; braucht `wpctl` aus wireplumber) · Music Assistant 2.10.15 als Podman-Quadlet (`/etc/containers/systemd/music-assistant.container`, Netz des Hosts, Daten unter `/var/lib/heypi/music-assistant`, höchstens 1,5 Kerne und 2 GB) · nginx-Seite `hey.pi.e-ip.eu` mit den Zertifikatsdateien der vorhandenen Seite · Prüfung am Ende, bei Fehlstart zurück auf die vorige Fassung. Protokoll `/var/log/heypi/einrichtung.log`.
- Befehl `heypi` (`/usr/local/sbin/heypi`, Verweis auf `current/deploy/heypi`): `status`, `schluessel` (auch Monitor-Link), `neuer-schluessel [monitor]`, `kalender` (fragt die Privatadressen unsichtbar ab, speichert sie, prüft und meldet Termine und erkannte Absagen; `kalender pruefen`, `kalender aus`), `monitor an|aus|status` (schreibt `~/.config/heypi/monitor-adresse` (0600) und `~/.config/autostart/heypi-monitor.desktop` → `deploy/heypi-kiosk`: wartet auf `/api/gesund`, räumt „Seiten wiederherstellen?“ weg, startet Chromium mit eigenem Profil `~/.config/heypi-kiosk`), `ma-schluessel` (meldet sich mit Benutzername/Passwort bei Music Assistant an, legt einen langlebigen Schlüssel an, schaltet die Anbieter Squeezelite und Radio Browser ein und Smart Fades ab), `smart-fades-aus` (mit dem gespeicherten Schlüssel), `update [Version]` (meldet verständlich, wenn das Archiv noch fehlt) (lädt das Release, prüft die Prüfsumme, ruft `install.sh` auf), `ma-update Version`, `neustart`, `protokoll`.
- Music Assistant, gelernt beim Test mit 2.10.15: Ohne Konto antwortet `/api` mit 503 „Setup required“; das erste Konto lässt sich nur in den ersten 15 Minuten nach dem Start anlegen (danach Neustart). Langlebige Schlüssel gelten ein Jahr. Der Anbieter Squeezelite ist nicht von selbst an. Smart Fades (neuronales Netz für Überblendungen, Torch) schaltet Music Assistant ab 6 GB und 4 Kernen von selbst ein; abschalten per `config/providers/save` mit `values: { enabled: false }`. Keine `--memory`-Grenze für den Container: Raspberry Pi OS hat den Speicher-Controller der cgroups oft aus, der Container startete dann nicht. Das HTTP-API liefert das Ergebnis direkt als JSON, Fehler als `{ error_code, details }` mit HTTP-Status.
- Macht Florian selbst: Konto in Music Assistant (`http://192.168.137.42:8095`), Apple-Music-Anmeldung dort (läuft nach 180 Tagen ab), `sudo heypi ma-schluessel`, DNS-Rebind-Ausnahme für `hey.pi.e-ip.eu`, Siri-Kurzbefehl (`docs/SIRI-KURZBEFEHL.md`).
- Getestet: HeyPi gegen ein echtes Music Assistant 2.10.15 mit squeezelite (Test-Anbieter statt Apple Music): spielen, Pause, weiter, nächstes, zurück, Lautstärke, Status, Fehlerfälle. `install.sh` in einem Debian-13-Behälter mit echtem apt, nginx und Zertifikat; systemd, loginctl und podman dort als Attrappen. `heypi kalender`, `monitor an/aus`, `neuer-schluessel monitor` mit Attrappen für systemctl und chromium; ein echter Kiosk-Start am Pi steht noch aus. Lautstärke-Helfer: Bündel mit wpctl-Attrappe; echtes PipeWire und die systemd-Härtung am Pi stehen noch aus.
- Kalender-Last (Messung in der Arbeitsumgebung): 6,7 MB mit 15 000 Terminen in 0,2 s gelesen (dank 400-Tage-Grenze, ohne 0,8 s); 20 alte Tagesserien aufklappen 0,45 s. Der Pi ist etwa drei- bis viermal langsamer, dazu 50 % CPU. Gelesen wird im Hauptfaden: Wird es zu zäh, einen Worker-Thread oder Prüfpunkte (`RecurExpansion.toJSON()`) nehmen.

## Phasen

1. **Version 1 – Musik:** Web-App, Siri-Kurzbefehl, Music Assistant. *Stand 08.12.2026: 0.1.3 auf dem Pi eingespielt (Florian, 08.12.); Music Assistant mit Konto, Apple Music, Squeezelite und Radio Browser; HeyPi erreicht den Lautsprecher, die Web-App ist erreichbar. GitHub Actions startete am 07.12. abends etwa eine halbe Stunde lang keine Läufe und holte sie dann nach (v0.1.1 bleibt ohne Archiv). Offen: `sudo heypi smart-fades-aus` bestätigen, Siri-Kurzbefehl einrichten und testen.*
2. **Version 1.1 – Monitor** (nach der Installation von Version 1): Seite `/monitor` für den Bildschirm am Pi, im Kiosk-Chromium über den labwc-Autostart. Inhalt: Google-Kalender als Wochenansicht, unten „Läuft gerade: Titel – Künstler“. Anfang eines Monitors aus Kacheln (später Raumtemperatur, Wetter). Geklärt (ausführlich in `claude/heypi-monitor-kalender.md` im Projekt):
   - **Daten:** Googles „Privatadresse im iCal-Format“; der Server holt sie und wertet sie mit ical.js aus (Wiederholungen, EXDATE, geänderte Vorkommen, Zeitzonen; MPL-2.0, in die Drittlizenzen). `CalendarPort` mit iCal-Adapter und Attrappe (gleiches Wochenmuster mit KW im Titel). Keine Calendar-API (eigenes Cloud-Projekt), kein Abruf im Browser (CORS), keine fertige Kalender-App.
   - **Schnittstelle:** `GET /api/kalender?von=JJJJ-MM-TT&bis=JJJJ-MM-TT` (höchstens 6 Wochen) → `{ erreichbar, stand, kalender: [{ name, farbe }], termine: [{ id, titel, ort?, beginn, ende, ganztags, abgesagt, kalender }], fehler? }`. Abruf nur bei Bedarf (gilt `HEYPI_KALENDER_MINUTEN`, Standard 10), nie zwei gleichzeitig, mit Zeit- und Größenlimit; bei Fehlern den letzten Stand mit `fehler` weitergeben.
   - **Einstellungen:** `HEYPI_KALENDER_ICS` (eine oder mehrere Adressen; Reihenfolge = Farbe und Vorrang; ein Geheimnis: nie protokollieren, nie ins Repo; lokale Dateien erlaubt), `HEYPI_KALENDER_ICH` (eigene Adressen, falls die Ableitung aus der Kalender-Adresse nicht reicht), `HEYPI_ZEITZONE` (Standard `Europe/Berlin`).
   - **Regeln:** Abgelehnte Termine (eigener Teilnehmer mit `PARTSTAT=DECLINED`) durchgestrichen und blass zeigen – so markiert Florian Abgesagtes. `STATUS:CANCELLED` weglassen. Doppelte Termine (gleiche UID, gleicher Beginn) nur einmal; der zuerst eingetragene Kalender gewinnt. Nur eingetragene Kalender zeigen. Offen: ob die Privatadresse abgelehnte Termine überhaupt mitliefert – beim ersten echten Abruf prüfen.
   - **Anzeige:** eigenes Wochenraster in Preact mit eigenem Vite-Einstieg (Mo–So, Kopf „KW 50 · 7.–13. Dezember 2026“ mit Uhr, Zeile für Ganztägiges, Stundenraster füllt die Höhe ohne Scrollen, Standard 7–20 Uhr und bei Bedarf weiter, Überlappendes nebeneinander, heute hervorgehoben mit Jetzt-Linie, Vergangenes gedimmt). Blättern mit ←/→, Bild↑/↓, n/p, j/k, t/Pos1 und Klick auf den Rand; nach 10 Minuten ohne Eingabe zurück zur aktuellen Woche. Sparsam: Kalender alle 5 Minuten, Status alle 15 Sekunden, Uhr einmal pro Minute, keine Animationen; dunkel, große Schrift.
   - **Tests:** iCal-Beispiele (Wiederholung mit EXDATE und geändertem Vorkommen, abgesagtes Vorkommen, mehrtägig ganztägig, abgelehnt, UTC und TZID, Woche mit Zeitumstellung), Wochenrechnung, Anordnung; Playwright mit `timezoneId: 'Europe/Berlin'`.
   - **Entschieden (08.12.2026):** eigener Schlüssel für den Kiosk; Mauszeiger per CSS nach 3 s ausgeblendet. Nachtrag Florian: Der Monitor steuert die Musik (Pause/Weiter, Nächstes, Musikwunsch), die Lautstärke regelt HeyPi am ganzen Pi.
   - *Umgesetzt in 0.2.0 (08.12.2026, samt Lautstärke des Pi), auf dem Pi eingespielt. `heypi kalender`: zehn Kalender (Termine, Familie, Holzmarkt / Bamberg, Hours, Jahreskreis, Todoist, Work (fix), Work (flex), Zeiträume, Work & Family), alle abrufbar; 8 abgelehnte Termine in sechs Wochen erkannt – die Privatadresse liefert Absagen also mit. `heypi monitor an` scheiterte: Chromium war nicht installiert. 0.2.1: zwölf Farben statt sechs (zehn Kalender), `monitor an` bietet die Installation von Chromium an. Offen: 0.2.1 einspielen, `sudo heypi monitor an`, Neustart, Kiosk ansehen; prüfen, ob „lauter“ den Desktop-Regler bewegt; ob der Monitor mit zehn Kalendern zu voll wird (dann Kalender weglassen oder Legende/Filter bauen).*
3. **Version 2 – Heizung:** Bosch Smart Home Controller II (lokale REST-Schnittstelle mit Client-Zertifikat; Kopplung über die Taste am Controller und das Systempasswort): Raumtemperatur setzen und abfragen, Räume per unscharfem Abgleich („stell das Wohnzimmer auf 21 Grad“), Raumtemperatur als Kachel auf dem Monitor. Der Controller braucht ein LAN-Kabel zur Fritzbox.
4. **Danach:** Claude über MCP, Mikrofon am Pi mit openWakeWord für ein echtes „Hey Pi“, weitere Lautsprecher in Music Assistant, Wetter-Kachel.

## Arbeitsweise

- Entwickelt wird im Chat des Projekts „Digitalisierungen“: Claude schreibt Code und Tests in seiner Arbeitsumgebung und schiebt nach GitHub. Commits auf Deutsch, kurz, mit Co-Autor-Zeile.
- Florian: Repo-Freigaben, sudo-Schritte auf dem Pi, Apple-ID-Anmeldung, Kurzbefehl.
- Stand halten: Whiteboard „HeyPi – Architektur“, dieses Dokument und `claude/heypi-konzept.md` im Projekt.
