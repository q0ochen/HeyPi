# HeyPi

Sprachsteuerung für den Raspberry Pi: „Hey Pi, spiel Musik von Norah Jones“ – und die Lautsprecher am Pi spielen. Bedienung über einen Siri-Kurzbefehl oder eine Web-App mit großem Mikrofon-Knopf. Die Spracherkennung läuft auf dem iPhone bzw. im Browser; der Pi bekommt nur Text, versteht ihn mit festen deutschen Satzmustern und steuert [Music Assistant](https://www.music-assistant.io/). Keine Cloud, keine Kosten.

> Stand: Version 0.1 – Musik per Text und Sprache, Web-App, Einrichtungsskript für den Pi. Getestet gegen Music Assistant 2.10.15 mit squeezelite.

## Was HeyPi versteht

| Sag … | HeyPi … |
|---|---|
| „Spiel Musik von Norah Jones“ | spielt den Künstler |
| „Spiel das Album Come Away with Me“ | spielt das Album |
| „Spiel meine Playlist Sport“ | spielt die Playlist |
| „Spiel Radio Bayern 3“ | spielt den Sender |
| „Spiel Hallelujah von Leonard Cohen“ | sucht in allem und nimmt den besten Treffer |
| „Pause“, „weiter“, „stopp“ | steuert die Wiedergabe |
| „Nächstes Lied“, „zurück“ | springt |
| „Lauter“, „leiser“, „Lautstärke 30 Prozent“ | ändert die Lautstärke |
| „Was läuft gerade?“ | sagt Titel und Künstler |
| „Hilfe“ | zählt das hier auf |

„Hey Pi“ und Höflichkeiten („bitte“, „mal“) dürfen davorstehen; Umformulierungen wie „Kannst du Queen spielen?“, „Ich will Radio Bayern 3 hören“ oder „Mach die Musik aus“ klappen auch. Erkennungsfehler wie „Nora Jones“ gleicht HeyPi über den Klang aus (Kölner Phonetik).

## Aufbau

```
iPhone (Siri-Kurzbefehl) ─┐
Browser (Web-App)  ───────┼─ HTTPS ─► nginx ─► HeyPi (Node) ─► Music Assistant ─► squeezelite ─► Monitor-Lautsprecher
später Claude (MCP) ──────┘                                    (Apple Music, Radio)
```

| Paket | Inhalt |
|---|---|
| `packages/core` | Satzmuster, unscharfer Abgleich, Antwortsätze – ohne Ein- und Ausgabe |
| `packages/server` | Schnittstelle (Fastify), Adapter für Music Assistant, Attrappe |
| `packages/web` | Web-App (Vite + Preact) |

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

Statt `text` geht auch `kandidaten` (bis zu 10 Erkennungsergebnisse, das wahrscheinlichste zuerst). `GET /api/status` meldet Musik, Lautstärke und ob Music Assistant erreichbar ist.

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

## Entwickeln

Voraussetzungen: Node 22, Google Chrome (für die Browsertests).

```sh
npm ci
npm run check        # Typen, Lint, Tests, Bau, Rauchtest, Browsertests
```

Server mit Musik-Attrappe und Web-App starten:

```sh
cp packages/server/.env.example packages/server/.env
npm run build --workspace @heypi/web
npm run dev:server   # http://127.0.0.1:8930/#token=nur-zum-entwickeln-1234
```

Wird auf GitHub ein Release veröffentlicht (Tag `v<Version>`), baut GitHub Actions das Archiv mit Server-Bündel, Web-App, Einrichtungsskript und Lizenzen und hängt es samt Prüfsumme an.

## Auf dem Pi einrichten

Kurz: Release laden, Prüfsumme prüfen, `sudo bash heypi-<Version>/deploy/install.sh`. Das Skript richtet HeyPi, Music Assistant (Podman-Container), squeezelite und nginx ein und lässt sich gefahrlos wiederholen. Danach verwaltet der Befehl `heypi` alles (`status`, `schluessel`, `ma-schluessel`, `update` …). Schritt für Schritt: [docs/EINRICHTUNG.md](docs/EINRICHTUNG.md).

## Siri-Kurzbefehl

Anleitung: [docs/SIRI-KURZBEFEHL.md](docs/SIRI-KURZBEFEHL.md).

## Lizenz

[CC0 1.0](LICENSE) – gemeinfrei. Teile der Sprachlogik und der Spracheingabe stammen aus [Drink With Me](https://github.com/q0ochen/DrinkWithMe) (ebenfalls CC0). Die Lizenzen der eingebündelten Pakete liegen jedem Release bei (`THIRD-PARTY-LICENSES.txt`).
