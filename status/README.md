# Statusmonitor

Eine Zeile, die sagt, wie es dem Pi geht – auch dann, wenn er weg ist:

- **grün:** Alles in Ordnung
- **orange:** Der Pi meldet sich, aber etwas stimmt nicht, z. B. „Kabel gestört, läuft über WLAN“
- **rot:** Seit 6 Minuten keine Meldung, „Nicht erreichbar seit 17:05 Uhr“

Sie steht auf `https://status.pi.e-ip.eu`, als RSS-Feed unter `https://status.pi.e-ip.eu/?feed` und in der Web-App von HeyPi unter der Lautstärke (antippen öffnet die Seite).

```
Pi: statusmelder ── alle 2 Minuten, HTTPS ──► lima-city: melden.php ─► daten/stand.json
    (Benutzerdienst, ohne sudo)                          index.php ──┬─► Seite mit einer Zeile
                                                                     ├─► ?json ─► Web-App von HeyPi
                                                                     └─► ?feed ─► Feedreader
```

Der Pi meldet sich selbst. Umgekehrt geht es nicht: Der Webspace kommt nicht ins Heimnetz, und eine Portfreigabe soll es nicht geben.

## Wann es orange wird

Gedeutet wird auf der Statusseite (`web/kern.php`, Grenzen ganz oben), der Pi schickt nur Werte.

| Bereich | Orange, wenn … |
|---|---|
| Internet | der Wächter `internetstabilitaet` im Notweg (WLAN) oder bei Vodafone ist, nicht läuft, oder in den letzten 6 Stunden 3 oder mehr Störungen gesehen hat (was binnen 5 Minuten aufeinander folgt, zählt als eine; Hochfahren zählt nicht) |
| Stabilität | ein Dienst fehlt (HeyPi, Music Assistant, Lautsprecher, Drucker, Webserver, Kontakte, Mail-Abgleich) oder ein anderer ausgefallen ist; der Pi ohne sauberes Herunterfahren neu gestartet hat (12 Stunden lang); SD-Karte oder USB-Platte in den letzten 24 Stunden Fehler gemeldet haben; Unterspannung aufgetreten ist |
| Auslastung | die Last über 15 Minuten alle Kerne füllt, der Pi drei Meldungen lang 80 °C oder mehr hat, weniger als 8 % Arbeitsspeicher oder 1,5 GB auf der SD-Karte frei sind |

Fehlt ein einzelner Wert, ist das kein Alarm. In den ersten 10 Minuten nach dem Start dürfen Dienste noch fehlen.

## Öffentlich

Die Seite hat kein Passwort, damit HeyPi und Feedreader sie lesen können. Sie zeigt nur die Zeile und ihren Verlauf, keine Adressen, Namen oder Messwerte. Melden kann nur, wer den Schlüssel hat: Er liegt auf dem Pi in `~/.config/statusmelder/kopf`, auf dem Webspace nur sein SHA-256-Wert.

## Einrichten

1. Bei lima-city, in dieser Reihenfolge:
   - Dateimanager: leeren Ordner `status` anlegen.
   - Domains → e-ip.eu → DNS verwalten: CNAME `status.pi` → `e-ip.eu`. Ohne eigenen Eintrag gilt `*.pi.e-ip.eu`, und das ist der Pi (192.168.137.42).
   - Webseiten → Subdomain erstellen: `status.pi` unter e-ip.eu, vorhandenes Verzeichnis `/status`.
2. `status/packen.sh` baut ein einziges Skript (`release/statusmonitor-einrichten.sh`). Auf dem Pi ohne sudo starten:

   ```sh
   bash ~/Claude/statusmonitor-einrichten.sh
   ```

   Es lädt die Seite über den SSH-Zugang aus `~/.config/lima-upload` hoch, richtet den Melder als Benutzerdienst ein und prüft alles. Ein zweiter Lauf erneuert beides.
3. HeyPi ab 0.2.11 trägt die Statusseite beim nächsten `sudo heypi update` selbst ein. Von Hand: `sudo heypi statusseite https://status.pi.e-ip.eu`, abschalten mit `aus`.

Nachsehen: `bash ~/Claude/statusmonitor-einrichten.sh stand`. Zurück: dasselbe mit `zurueck`.

## Prüfen

Läuft ab PHP 7.4, geprüft mit 7.4, 8.1 (so steht der Webspace am 19.12.2026), 8.3 und 8.5.

```sh
php status/test/kern.test.php
python3 status/test/test_statusmelder.py
```
