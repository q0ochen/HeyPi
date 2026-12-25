# HeyPi

Sprachsteuerung für den Raspberry Pi: „Hey Pi, spiel Musik von Norah Jones“ – und die Lautsprecher am Pi spielen. Bedienung über einen Siri-Kurzbefehl oder eine Web-App mit großem Mikrofon-Knopf. Die Spracherkennung läuft auf dem iPhone bzw. im Browser; der Pi bekommt nur Text, versteht ihn mit festen deutschen Satzmustern und steuert [Music Assistant](https://www.music-assistant.io/). Keine Cloud, keine Kosten.

Dazu eine **Monitor-Seite** für den Bildschirm am Pi: der Google-Kalender als Wochenansicht und darunter, was gerade läuft – mit Pause/Weiter, Nächstes und einem Feld für Musikwünsche. Dieselbe Woche gibt es als sparsame **Text-Ansicht** fürs Terminal, auch per SSH (`heypi-monitor text`), und als **Konsole für den Fernseher** (`/konsole`): eine kleine App für den Chromecast mit Google TV oder einen Fire TV Stick zeigt sie im Vollbild, bedient mit der Fernbedienung, darunter das Wetter am Ort des Fernsehers – [docs/FERNSEHER.md](docs/FERNSEHER.md).

Im Kopf der Web-App steht in einer Zeile, **wie es dem Pi geht**: grün, orange oder rot. Sie kommt von einer eigenen kleinen Statusseite außerhalb des Heimnetzes (auch als RSS-Feed) und erscheint deshalb auch dann, wenn der Pi weg ist. Antippen zeigt dort die Werte dahinter, von der Temperatur bis zu den Diensten; Fremde sehen nur die Zeile – [status/README.md](status/README.md).

„Lauter“, „leiser“ und „Lautstärke 30 Prozent“ regeln die **Lautstärke des ganzen Pi** (dieselbe wie der Lautsprecher-Regler auf dem Desktop); Music Assistant spielt immer mit 100 %.

> Stand: Version 0.2 – Musik per Text und Sprache, Web-App, Monitor mit Wochenkalender, Konsole für den Fernseher, Einrichtungsskript für den Pi. Getestet gegen Music Assistant 2.10.15 mit squeezelite.

## Was HeyPi versteht

| Sag … | HeyPi … |
|---|---|
| „Spiel Musik von Norah Jones“ | spielt den Künstler |
| „Spiel das Album Come Away with Me“ | spielt das Album |
| „Spiel meine Playlist Sport“ | spielt die Playlist |
| „Spiel Radio Bayern 3“ | spielt den Sender |
| „Spiel Hallelujah von Leonard Cohen“ | sucht in allem und nimmt den besten Treffer |
| „Sender aus diesem Lied“, „Spiel was Ähnliches“ | macht aus dem laufenden Lied einen Sender, wie „Sender erstellen“ in Apple Music (in der Web-App: Klick auf den Titel) |
| „Pause“, „weiter“, „stopp“ | steuert die Wiedergabe |
| „Nächstes Lied“, „zurück“ | springt |
| „Lied wiederholen“, „Wiederholung aus“ | spielt das laufende Lied in Dauerschleife bzw. hört damit auf; neue Musik („Spiel …“) beendet die Wiederholung |
| „Endlos weiterspielen“, „Endlos aus“ | nach dem letzten Lied der Warteschlange geht die Musik weiter (in Music Assistant „Autoplay“, früher „Don't stop the music“); schließt „Lied wiederholen“ aus und bleibt bei neuer Musik an |
| „Lied als Favorit merken“, „Das Lied gefällt mir“ | legt das laufende Lied zu den Favoriten; Music Assistant gibt es an Apple Music weiter (in der Web-App: der Stern rechts neben dem Titel). Entfernen geht nur in Apple Music – Music Assistant meldete Apple sonst „Weniger vorschlagen“ |
| „Zufallswiedergabe an“, „Zufallswiedergabe aus“ | mischt die Warteschlange bzw. spielt wieder der Reihe nach (bei einem Sender geht beides nicht: Er sucht die Lieder selbst aus) |
| „Lauter“, „leiser“, „Lautstärke 30 Prozent“ | ändert die Lautstärke |
| „Was läuft gerade?“ | sagt Titel und Künstler |
| „Wie lange noch?“, „Countdown aus“, „Countdown an“ | sagt, wie lange der Countdown noch läuft („Noch 335 Stunden, also 13 Tage, 23 Stunden und 48 Minuten …“), oder blendet ihn oben in der Web-App aus und wieder ein |
| „Hilfe“ | zählt das hier auf |

„Hey Pi“ und Höflichkeiten („bitte“, „mal“) dürfen davorstehen; Umformulierungen wie „Kannst du Queen spielen?“, „Ich will Radio Bayern 3 hören“ oder „Mach die Musik aus“ klappen auch. Erkennungsfehler wie „Nora Jones“ gleicht HeyPi über den Klang aus (Kölner Phonetik).

Die Web-App zeigt die Sätze unten unter **Befehle**; ein Klick legt einen Satz ins Eingabefeld. Das Feld bedient sich wie eine Befehlszeile: ↑ und ↓ holen frühere Eingaben zurück, Esc leert es, und am Rechner kann man einfach lostippen. Darunter liegt eine Steuerleiste aus Symbolen: zurück, Pause/Weiter, nächstes Lied, Wiederholen, Zufallswiedergabe, leiser, lauter. Der Wiederholen-Knopf schaltet reihum: Lied wiederholen, endlos weiterspielen (∞), aus. Was an ist, ist hervorgehoben; bei einem Sender sind Wiederholen und Zufall blass. Der Stern rechts neben dem Titel macht das laufende Lied zum Favoriten (gefüllt: schon einer).

Unten unter **Neustart** gibt es zwei Knöpfe: „Nur Powerline“ startet den Powerline-Adapter am Pi neu (wenn er hängt; etwa 10 Sekunden), und was dabei herauskam, steht in der Web-App bei den Antworten. „Powerline und Pi“ schickt dem Adapter „neu starten“ und startet gleich danach den Pi neu (etwa eine Minute) – hängt der Adapter, hilft ein Neustart des Pi allein nicht. Beides nur mit dem Hauptschlüssel. HeyPi legt dafür nur einen Vermerk an, den Rest machen zwei kleine Dienste. Die Adresse des Adapters sucht die Einrichtung selbst; sie steht nur in den Einstellungen auf dem Pi. Ohne Adapter heißt der zweite Knopf wie früher „Pi neu starten“.

Ganz oben, über dem Lied, kann ein **Countdown** stehen: Tage, Stunden, Minuten und Sekunden, darunter groß die Stunden insgesamt. Gestellt wird er unten unter **Timer** (Ende, Uhrzeit, Titel); er gilt für alle Geräte. Der Pfeil klappt ihn zu einer Zeile zusammen, das merkt sich jedes Gerät selbst. Er rechnet nur mit der Uhr des Geräts und steht darum auch unterwegs ohne Verbindung zum Pi da.

## Aufbau

```
iPhone (Siri-Kurzbefehl) ─┐
Browser (Web-App)  ───────┼─ HTTPS ─► nginx ─► HeyPi (Node) ─► Music Assistant ─► squeezelite ─► Monitor-Lautsprecher
später Claude (MCP) ──────┘                         │          (Apple Music, Radio)
Kiosk-Chromium am Pi (/monitor) ── http://127.0.0.1 ─┤
Terminal (heypi-monitor text) ──── http://127.0.0.1 ─┤
Chromecast/Fire TV (/konsole) ──── HTTPS über nginx ─┤
                                                    ├──► Google Kalender (Privatadresse im iCal-Format)
                                                    ├──► heypi-lautstaerke (als Desktop-Benutzer) ─► PipeWire (Lautstärke des Pi)
                                                    └──► Vermerk in /run/heypi ─► heypi-powerline (nur CAP_NET_RAW) ─► Powerline-Adapter
                                                                                 └─► heypi-neustart ─► (Adapter anstoßen) ─► Neustart des Pi

statusmelder auf dem Pi ── alle 2 Minuten ──► Statusseite beim Webhoster ──► Statuszeile in der Web-App, RSS
```

| Paket | Inhalt |
|---|---|
| `packages/core` | Satzmuster, unscharfer Abgleich, Antwortsätze, Kalendertage und Zeitzonen, der Zeichner der Text-Ansicht (`src/textview/`) – ohne Ein- und Ausgabe |
| `packages/server` | Schnittstelle (Fastify), Adapter für Music Assistant und iCal-Kalender (ical.js), Attrappen; dazu der Lautstärke-Helfer und die Text-Ansicht fürs Terminal (`src/terminal/`) als eigene kleine Programme |
| `packages/web` | Web-App und Monitor-Seite (Vite + Preact), Konsole für den Fernseher (`src/konsole/`, ohne Preact) |
| `status` | Statusmonitor: Statusseite (PHP, beim Webhoster), Melder auf dem Pi (Python) und Einrichtungsskript |
| `tv` | TV-App „HeyPi“ für Google TV und Fire TV: eine Activity mit WebView, gebaut ohne Gradle (`tv/build.sh`) |

## Schnittstelle

Alle Aufrufe außer `/api/gesund` brauchen `Authorization: Bearer <Zugangsschlüssel>`.

```http
POST /api/befehl
Content-Type: application/json

{ "text": "Spiel Musik von Norah Jones" }
```

```json
{ "verstanden": true, "aktion": "play", "antwort": "Ich spiele Musik von Norah Jones.", "erkannt": "Spiel Musik von Norah Jones", "gespielt": { "art": "artist", "name": "Norah Jones", "kuenstler": [] } }
```

Statt `text` geht auch `kandidaten` (bis zu 10 Erkennungsergebnisse, das wahrscheinlichste zuerst). `GET /api/status` meldet Musik, Lautstärke, Wiederholen, Zufall, endlos, ob das laufende Lied ein Favorit ist (`favorit`), ob Music Assistant erreichbar ist und welche Statusseite eingetragen ist (`statusseite`). `neustart` sagt, was sich unter „Neustart“ neu starten lässt, und wie der letzte Powerline-Neustart steht (`zustand`: `angefordert`, `laeuft` mit `schritt`, dann `geklappt`, `nicht-zurueck`, `nicht-neu-gestartet`, `keine-antwort` …). `POST /api/powerline` (nur Hauptschlüssel) stößt ihn an: 202, oder 409, wenn schon einer läuft. `POST /api/neustart` startet den Pi neu, mit eingetragenem Adapter den Adapter gleich mit. `GET /api/statusseite` antwortet nur Programmen auf dem Pi selbst: Der Melder holt dort den Fingerabdruck des Schlüssels, mit dem der Link aus HeyPi die Einblicke der Statusseite öffnet.

`GET /api/kalender?von=2026-12-07&bis=2026-12-13` liefert die Termine der Tage (höchstens sechs Wochen, `bis` einschließlich): Wiederholungen aufgeklappt, abgesagte Termine weggelassen, eigene Absagen als `"abgesagt": true` (wie in Google Kalender: Abgelehnt hat die Adresse des Kalenders selbst, bei weiteren Kalendern also `…@group.calendar.google.com`), doppelte Termine aus mehreren Kalendern nur einmal.

```json
{ "erreichbar": true, "stand": "2026-12-08T15:20:00.000Z", "zeitzone": "Europe/Berlin",
  "kalender": [{ "name": "Florian", "farbe": "#3b5bdb" }],
  "termine": [{ "id": "…", "titel": "Elternabend", "beginn": "2026-12-10T17:00:00.000Z", "ende": "2026-12-10T18:30:00.000Z", "ganztags": false, "abgesagt": true, "kalender": 0 }] }
```

Ganztägiges steht als Tag mit ausschließendem Ende (`"beginn": "2026-12-09", "ende": "2026-12-12"`). Der Monitor hat einen eigenen Schlüssel (`HEYPI_MONITOR_TOKEN`), der sich getrennt erneuern lässt; er darf Kalender und Status lesen und Befehle schicken. `GET /api/konsole` nennt der Konsole die Kalender, die langes OK aus- und einblendet (`{ "ausblenden": ["Work & Family"] }`).

`GET /api/wetter` liefert das Wetter für den Ort, aus dessen Netz die Anfrage kommt (`HEYPI_ORTE`; `?ort=Bamberg` wählt einen Ort mit Namen). Temperaturen in °C, `nass` sagt, ab welcher Stunde es regnet oder schneit (heute ab jetzt, morgen tagsüber), Warnungen des DWD stehen als kurze Namen da:

```json
{ "ort": "Bamberg", "stand": "2026-12-20T11:45:13.272Z", "jetzt": { "temperatur": 4.9, "wetter": "cloudy" },
  "heute": { "tag": "2026-12-20", "min": 0.6, "max": 6.3, "wetter": "cloudy", "nass": { "wetter": "rain", "ab": 16 } },
  "morgen": { "tag": "2026-12-21", "min": 0.5, "max": 3.9, "wetter": "cloudy", "nass": null },
  "warnungen": ["Frost"], "quelle": "Deutscher Wetterdienst (über Bright Sky)" }
```

`PUT /api/countdown` stellt den Countdown oben in der Web-App (nur mit dem Hauptschlüssel): `{ "an": true, "ende": "2027-01-04T11:00:00Z", "titel": "Ferien" }` blendet ihn ein, `{ "an": false }` aus; ohne `ende` gilt das gespeicherte. `GET /api/status` meldet ihn als `countdown` (auch ausgeblendet, `null`: nie gestellt).

`GET /heypi.apk` (ohne Schlüssel) liefert die TV-App, die `heypi update` neben den Server legt – zum Nachinstallieren am Fernseher.

## Einstellungen

Der Server liest seine Einstellungen aus der Umgebung (auf dem Pi aus `/etc/heypi/heypi.env`):

| Variable | Vorgabe | Bedeutung |
|---|---|---|
| `HEYPI_TOKEN` | – (Pflicht, ≥ 16 Zeichen) | Zugangsschlüssel für Web-App und Kurzbefehl |
| `HEYPI_PORT` | `8930` | Port auf 127.0.0.1 |
| `MA_URL` | `http://127.0.0.1:8095` | Music Assistant |
| `MA_TOKEN` | – | langlebiger Zugangsschlüssel aus Music Assistant (Einstellungen → Profil) |
| `MA_PLAYER` | `1337-Pi` | Name des Lautsprechers in Music Assistant |
| `HEYPI_LOG_LEVEL` | `info` | `debug` zeigt mehr im Journal |
| `HEYPI_MONITOR_TOKEN` | – | eigener Schlüssel für den Monitor (≥ 16 Zeichen, anders als `HEYPI_TOKEN`) |
| `HEYPI_LAUTSTAERKE_SOCKET` | – | Steckdose des Helfers `heypi-lautstaerke`: Lautstärke des ganzen Pi statt des Lautsprechers in Music Assistant (auf dem Pi `/run/heypi-lautstaerke/socket`) |
| `HEYPI_KALENDER_ICS` | – | Kalender: Googles „Privatadresse im iCal-Format“ oder absolute Dateipfade, mehrere durch Leerzeichen getrennt; die Reihenfolge bestimmt den Vorrang und, ohne eigene Farben, die Farbe. **Geheim** – erscheint in keinem Protokoll |
| `HEYPI_KALENDER_FARBEN` | – | eigene Farben je Kalendername wie in Google Kalender: `Termine=#9FC6E7; Familie=#B3DC6C` (setzt `sudo heypi kalender farben`); die iCal-Adresse nennt keine Farbe |
| `HEYPI_KALENDER_ICH` | aus der Kalender-Adresse | weitere eigene E-Mail-Adressen, deren Absage in allen Kalendern zählt; bei Google-Kalendern nicht nötig (dort zählt die Adresse des Kalenders, auch bei weiteren Kalendern) |
| `HEYPI_KALENDER_MINUTEN` | `10` | so lange gilt ein Abruf der Kalender |
| `HEYPI_ZEITZONE` | `Europe/Berlin` | Tagesgrenzen und Zeiten ohne Zone |
| `HEYPI_STATUSSEITE` | – | Adresse der Statusseite (https), deren Zeile die Web-App zeigt (setzt `sudo heypi statusseite`); leer: keine Statuszeile |
| `HEYPI_KONSOLE_AUSBLENDEN` | – | Kalender (Namen wie in Google Kalender, mehrere durch `;`), die langes OK an der Konsole aus- und einblendet (setzt `sudo heypi konsole ausblenden`) |
| `HEYPI_COUNTDOWN_DATEI` | `countdown.json` im Zustandsordner (`STATE_DIRECTORY`, auf dem Pi `/var/lib/heypi/zustand`) | wo der Countdown liegt; ohne beides nur im Speicher |
| `HEYPI_ORTE` | – | Orte für das Wetter in der Konsole: `Name Netz Breite Länge`, mehrere durch `;`, etwa `Bamberg 192.168.178.0/24 49.89 10.89` (setzt `sudo heypi wetter`). Welcher Ort gilt, erkennt HeyPi am Netz des Fernsehers; leer: kein Wetter |

## Entwickeln

Voraussetzungen: Node 22, Google Chrome (für die Browsertests).

```sh
npm ci
npm run check        # Typen, Lint, Tests, Bau, Rauchtest, Browsertests
```

Server mit Attrappen für Musik, Kalender und Wetter und Web-App starten (Monitor unter `/monitor`, Konsole unter `/konsole`):

```sh
cp packages/server/.env.example packages/server/.env
npm run build --workspace @heypi/web
npm run dev:server   # http://127.0.0.1:8930/#token=nur-zum-entwickeln-1234
```

Wird auf GitHub ein Release veröffentlicht (Tag `v<Version>`), baut GitHub Actions das Archiv mit Server-Bündel, Web-App, Einrichtungsskript und Lizenzen und hängt es samt Prüfsumme an, dazu die TV-App (`heypi-konsole-<Version>.apk`). Die TV-App baut `tv/build.sh` auch lokal (braucht JDK 17 und im Android-SDK `build-tools;35.0.0` und `platforms;android-35`).

## Auf dem Pi einrichten

Kurz: Release laden, Prüfsumme prüfen, `sudo bash heypi-<Version>/deploy/install.sh`. Das Skript richtet HeyPi, Music Assistant (Podman-Container), squeezelite und nginx ein und lässt sich gefahrlos wiederholen. Danach verwaltet der Befehl `heypi` alles (`status`, `schluessel`, `ma-schluessel`, `kalender`, `monitor an`, `konsole`, `wetter`, `update` …). Schritt für Schritt: [docs/EINRICHTUNG.md](docs/EINRICHTUNG.md).

## Siri-Kurzbefehl

Anleitung: [docs/SIRI-KURZBEFEHL.md](docs/SIRI-KURZBEFEHL.md).

## Lizenz

[CC0 1.0](LICENSE) – gemeinfrei. Teile der Sprachlogik und der Spracheingabe stammen aus [Drink With Me](https://github.com/q0ochen/DrinkWithMe) (ebenfalls CC0). Die Lizenzen der eingebündelten Pakete liegen jedem Release bei (`THIRD-PARTY-LICENSES.txt`); darunter [ical.js](https://github.com/kewisch/ical.js) unter der MPL-2.0, unverändert eingebündelt. Die Konsole liefert [DejaVu Sans Mono](https://dejavu-fonts.github.io/) mit, auf die nötigen Zeichen verkleinert (Lizenz in `packages/web/src/konsole/schrift/LICENSE-DejaVu.txt` und in der Schrift selbst).

Wetterdaten: Datenbasis Deutscher Wetterdienst, abgerufen über [Bright Sky](https://brightsky.dev/) (kostenlos, ohne Konto). HeyPi fragt je Ort höchstens alle 30 Minuten.
