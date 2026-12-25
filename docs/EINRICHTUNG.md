# HeyPi auf dem Pi einrichten

Für Raspberry Pi OS 13 (Trixie, 64 Bit) mit Desktop, nginx und dem Zertifikat für `*.pi.e-ip.eu`. Dauer: rund 20 Minuten, davon einige Minuten Download (Music Assistant ist gut 1 GB groß).

Alle Befehle laufen im Terminal auf dem Pi oder per SSH vom Laptop. sudo fragt nach dem Passwort.

## 1. Herunterladen und prüfen

```sh
mkdir -p ~/einrichtung && cd ~/einrichtung
curl -fLO https://github.com/q0ochen/HeyPi/releases/download/v0.1.0/heypi-0.1.0.tar.gz
curl -fLO https://github.com/q0ochen/HeyPi/releases/download/v0.1.0/heypi-0.1.0.tar.gz.sha256
sha256sum -c heypi-0.1.0.tar.gz.sha256
tar -xzf heypi-0.1.0.tar.gz
sudo bash heypi-0.1.0/deploy/install.sh pruefen
```

`pruefen` ändert nichts. Es meldet, was fehlt oder stört, und endet mit „Bereit zum Einrichten“.

## 2. Einrichten

```sh
sudo bash heypi-0.1.0/deploy/install.sh
```

Das Skript

- installiert `nodejs`, `podman`, `squeezelite` und (falls nötig) `pipewire-alsa` aus Debian,
- legt HeyPi nach `/opt/heypi` und startet den Dienst `heypi` unter einem eigenen Benutzer,
- erzeugt den Zugangsschlüssel in `/etc/heypi/heypi.env`,
- schaltet den Systemdienst von squeezelite ab und startet squeezelite stattdessen als Benutzerdienst von `q0ochen` (nur so kommt er an PipeWire und damit an die Klinke zum Monitor),
- lädt Music Assistant und startet es als Dienst `music-assistant` (Podman-Container),
- legt die nginx-Seite `https://hey.pi.e-ip.eu` mit dem vorhandenen Zertifikat an,
- prüft am Ende alles und sagt, was als Nächstes kommt.

Bricht etwas ab, steht der Grund am Ende der Ausgabe und im Protokoll `/var/log/heypi/einrichtung.log`. Ein zweiter Lauf setzt fort; schon Erledigtes bleibt.

## 3. Music Assistant: Konto und Apple Music

Mehr braucht HeyPi in Music Assistant nicht: Squeezelite, Radio Browser und Smart Fades erledigt Schritt 4. Player-Anbieter für Geräte, die es nicht gibt (z. B. AirPlay), dürfen weg.

1. **Innerhalb von 15 Minuten** nach dem Start von Music Assistant im Browser öffnen (Laptop oder iPhone im Heimnetz): `http://192.168.137.42:8095`. Benutzernamen und Passwort (mindestens 8 Zeichen) festlegen. Die Frist ist ein Schutz von Music Assistant; ist sie verstrichen, startet `sudo heypi neustart` sie neu.
2. In Music Assistant bei den Einstellungen unter den Musikanbietern **Apple Music** hinzufügen und mit der Apple-ID anmelden. Die Anmeldung gilt 180 Tage; danach meldet HeyPi „Dazu habe ich nichts gefunden“, und es heißt hier wieder anmelden.

## 4. HeyPi mit Music Assistant verbinden

```sh
sudo heypi ma-schluessel
```

Fragt Benutzername und Passwort aus Schritt 3 (das Passwort wird nicht gespeichert), legt einen Schlüssel für HeyPi an (gilt ein Jahr), schaltet die Anbieter **Squeezelite** (der Lautsprecher „1337-Pi“) und **Radio Browser** (kostenlose Radiosender) ein, schaltet **Smart Fades** ab (KI-Überblendungen, die für jedes Lied ein neuronales Netz rechnen – zu viel Last für das geschlossene Gehäuse) und prüft die Verbindung.

## 5. Fritzbox

In der Sonneberger Fritzbox die DNS-Rebind-Ausnahme `hey.pi.e-ip.eu` eintragen (Heimnetz → Netzwerk → Netzwerkeinstellungen, dort wie bei `kontakte.pi.e-ip.eu`). In Bamberg klappt es auch ohne; für den Gleichklang dort ebenfalls eintragen.

## 6. Ausprobieren

```sh
sudo heypi schluessel
```

Den angezeigten Link einmal auf jedem Gerät öffnen (Laptop, iPhone); die Web-App merkt sich den Schlüssel. Dann den Mikrofon-Knopf antippen und „Spiel Radio Bayern 3“ sagen. Auf dem iPhone als Home-Bildschirm-App fragt sie einmal nach dem Schlüssel (Safari und Home-Bildschirm teilen ihn nicht).

Ganz unten in der Web-App klappt **Neustart** zwei Knöpfe auf, nur mit dem normalen Schlüssel, nicht mit dem des Monitors; die Auswahl ist zugleich die Rückfrage:

- **Nur Powerline** (ab 0.2.20): startet den Powerline-Adapter am Pi neu, wenn er hängt – statt über das Menü der Fritzbox. Etwa 10 Sekunden kein Netz über das Kabel; so lange steht oben „Powerline startet neu …“. Danach steht bei den Antworten, ob es geklappt hat, und unter dem Knopf, wie der letzte Neustart ausging. Antwortet der Adapter gar nicht, schickt der Pi nichts. War der Pi im Notweg über das WLAN, holt er sich danach gleich zurück ans Kabel.
- **Powerline und Pi** (ab 0.2.20, statt „Pi neu starten“): schickt dem Adapter „neu starten“ und startet gleich danach den Pi neu, ohne auf den Adapter zu warten – der ist nach 8 Sekunden wieder da, der Pi erst nach rund 50; so reißt die Verbindung nur einmal ab. Hängt der Adapter, hilft ein Neustart des Pi allein nämlich nicht. Der Pi startet in jedem Fall neu, auch wenn der Adapter nicht antwortet (für ihn höchstens 10 Sekunden). Nach etwa einer Minute ist HeyPi wieder da; die Musik startet danach nicht von selbst. Ob der Adapter mitgemacht hat, zeigt `sudo heypi powerline`.

Die Knöpfe für den Adapter gibt es nur, wenn die Einrichtung ihn am Kabel gefunden hat (sonst `sudo heypi powerline suchen`); ohne Adapter heißt der zweite Knopf wie bisher **Pi neu starten**. `sudo reboot` und das Menü am Desktop starten weiter nur den Pi.

Hängt der Adapter ganz, ist auch HeyPi nicht erreichbar: `hey.pi.e-ip.eu` zeigt auf die .42, und die hat der Pi im Notweg nicht. Dann per SSH an die .142 und `sudo heypi powerline neustart`, oder wie bisher über die Fritzbox.

## 7. Siri-Kurzbefehl

Anleitung: [SIRI-KURZBEFEHL.md](SIRI-KURZBEFEHL.md). Die Zeile für den Header kopiert die Web-App auf dem iPhone (unten „Schlüssel“ → „Schlüssel für Siri kopieren“); `sudo heypi schluessel` zeigt sie auch.

## 8. Monitor mit Wochenkalender (ab 0.2.0)

Der Bildschirm am Pi zeigt die Woche aus dem Google-Kalender und darunter, was gerade läuft.

1. HeyPi aktualisieren: `sudo heypi update`
2. Am Computer im Google Kalender: Einstellungen (Zahnrad) → links unter „Einstellungen für meine Kalender“ den Kalender wählen → „Kalender integrieren“ → **Privatadresse im iCal-Format** kopieren. Die Adresse ist ein Geheimnis: Wer sie hat, sieht alle Termine.
3. Auf dem Pi eintragen – die Eingabe bleibt unsichtbar, Enter ohne Adresse beendet:

   ```sh
   sudo heypi kalender
   ```

   Weitere Kalender nacheinander eingeben; der erste hat Vorrang bei doppelten Terminen. Den Schnippikeller-Kalender nicht eintragen. Am Ende zeigt der Befehl, wie viele Termine ankommen und ob abgelehnte Termine erkannt werden (sie erscheinen durchgestrichen).

   Farben wie in Google Kalender: Die iCal-Adresse verrät keine Farbe (Google merkt sie sich je Nutzer), darum stehen sie einmal auf dem Pi, je Kalendername. Ohne diesen Schritt bekommen die Kalender Farben nach ihrer Reihenfolge.

   ```sh
   sudo heypi kalender farben 'Termine=#9FC6E7; Familie=#B3DC6C'
   ```

   Ohne Werte zeigt `sudo heypi kalender farben` die Farben, mit `aus` gilt wieder die Reihenfolge. Auf hellen Farben schreibt der Monitor dunkel, sonst weiß – wie Google.
4. Monitor einrichten (fehlt Chromium, bietet `heypi monitor an` an, es zu installieren) und öffnen:

   ```sh
   sudo heypi monitor an
   heypi-monitor
   ```

   Der Monitor startet nicht von selbst (seit 0.2.4). Öffnen: im Terminal `heypi-monitor` (ohne sudo, auch per SSH) oder Startmenü → Zubehör → **HeyPi-Monitor**.

Bedienung:

- **Stunden:** Sichtbar sind 8 Stunden – 2 vor jetzt, 6 danach; das Fenster wandert mit der Uhr. Mausrad oder Pfeil hoch/runter scrollt, rechts ist eine schmale Leiste.
- **Wochen:** Pfeil links/rechts (oder Bild↑/↓, n/p, j/k) blättern, `t` oder Pos1 springt zu heute und jetzt, ein Klick an den linken oder rechten Rand blättert ebenfalls.
- **Ganztägiges** ist zugeklappt: Klick auf „▸ … ganztägige Termine“ oder Taste `g`.
- **Legende** oben: ein Klick blendet einen Kalender aus oder wieder ein; der Monitor merkt sich das. „Alle zeigen“ holt alle zurück.
- **Termin anklicken:** zeigt alles, was der Termin enthält (Zeit, Ort, Kalender, Beschreibung, Link, Teilnehmer). Schließen mit ×, Esc oder Klick daneben.
- **Aktualisieren** (Knopf oben in der Mitte oder Taste `r`): Der Pi holt die Kalender sofort neu von Google. Sonst lädt er sie alle 10 Minuten; wie schnell Google eine Änderung in der Privatadresse liefert, bestimmt Google.
- Nach 10 Minuten ohne Eingabe: aktuelle Woche, Stunden nach der Uhr, Ganztägiges zu. Der Mauszeiger verschwindet nach 3 Sekunden.
- **Schließen:** × oben rechts, Alt+F4 oder im Terminal `heypi-monitor zu`. Wieder öffnen: `heypi-monitor` oder Startmenü → Zubehör → **HeyPi-Monitor**. Ganz austragen: `sudo heypi monitor aus`.

Musik am Monitor: unten **Pause/Weiter** und **Nächstes**, daneben ein Feld für Musikwünsche („Norah Jones“, „Radio Bayern 3“ oder auch „Pause“) – Enter schickt ab. Enter oder `/` springt ins Feld, die Leertaste schaltet Pause/Weiter. Die Lautstärke regelst du am Pi selbst (Lautsprecher-Symbol), die Antwort auf einen Wunsch steht kurz unten links.

Auf einem anderen Bildschirm: den Monitor-Link aus `sudo heypi schluessel` öffnen. Der Monitor hat einen eigenen Schlüssel; `sudo heypi neuer-schluessel monitor` erneuert nur ihn.

### Text-Ansicht im Terminal

Dieselbe Woche als Text: braucht statt gut 400 MB für Chromium nur ein Terminal und ein kleines Node-Programm – am Pi und per SSH von jedem Rechner ohne Browser. Die Monitor-Seite bleibt die Hauptansicht; die Text-Ansicht ist die sparsame Ergänzung. Sie braucht dieselbe Einrichtung (`sudo heypi monitor an`; Chromium muss dafür nicht installiert sein).

```sh
heypi-monitor text                                   # am Pi, im Terminal
ssh -t q0ochen@192.168.137.42 heypi-monitor text     # vom Laptop (-t: mit Tasten und Farben)
ssh q0ochen@192.168.137.42 heypi-monitor text        # ohne -t: die Woche einmal als Liste
```

Am Pi auch über Startmenü → Zubehör → **HeyPi-Monitor (Text)**; F11 schaltet das Terminal auf Vollbild, Strg und + vergrößert die Schrift.

- Breites Fenster: sieben Spalten. Schmales Fenster (etwa das Handy per SSH): die Termine untereinander, ab heute.
- Tasten: Pfeil links/rechts (oder Bild↑/↓, n/p, j/k) blättert die Wochen, `t` oder Pos1 springt zu heute, Pfeil hoch/runter verschiebt die Zeilen, wenn nicht alles passt, `r` holt den Kalender sofort neu, Leertaste schaltet Pause/Weiter, `>` spielt das nächste Lied, `/` oder Enter öffnet das Feld für einen Musikwunsch, `q` beendet.
- Wie die Monitor-Seite: Status alle 15 Sekunden, Kalender alle 5 Minuten, nach 10 Minuten ohne Taste zurück zur aktuellen Woche. Abgelehnte Termine stehen mit ✗ und durchgestrichen da, Vergangenes blass.
- Ohne Farben: `NO_COLOR=1 heypi-monitor text`. Eine andere Woche: `heypi-monitor text --woche 2026-12-21`.

### Konsole am Fernseher (ab 0.2.10)

Dieselbe Woche groß auf dem Fernseher, bedient mit der Fernbedienung des Chromecast mit Google TV oder eines Fire TV Sticks: eine kleine App zeigt die Seite `/konsole` des Pi im Vollbild. Einrichten (einmal per adb vom Pi aus) und Tasten: [FERNSEHER.md](FERNSEHER.md). Auf dem Pi braucht es dafür nur `sudo heypi konsole` (Link und `adb`-Befehl) und, wenn langes OK einen Kalender ausblenden soll, `sudo heypi konsole ausblenden 'Name'`.

Unten in der Konsole steht ab 0.2.14 das Wetter am Ort des Fernsehers: jetzt, Warnungen des Deutschen Wetterdienstes, heute und morgen. Welcher Ort gilt, erkennt HeyPi am Netz, aus dem der Fernseher fragt. Die Orte trägt einmal ein (Name, Netz der Wohnung, Breite und Länge der Ortsmitte):

```sh
sudo heypi wetter 'Sonneberg 192.168.137.0/24 50.35 11.17; Bamberg 192.168.178.0/24 49.89 10.89'
```

Der Befehl prüft die Schreibweise, startet HeyPi neu und zeigt das Wetter je Ort. Die Daten kommen kostenlos und ohne Konto vom DWD über Bright Sky; HeyPi fragt je Ort höchstens alle 30 Minuten.

## 9. Lautstärke (ab 0.2.0)

„Lauter“, „leiser“ und „Lautstärke 30 Prozent“ regeln die Lautstärke des ganzen Pi – dieselbe, die der Lautsprecher-Regler auf dem Desktop zeigt. Music Assistant spielt immer mit 100 %; HeyPi stellt das beim Abspielen und Weiterspielen sicher. Dafür richtet `install.sh` den kleinen Helfer `heypi-lautstaerke` ein: Er läuft als `q0ochen` (nur der kommt an PipeWire) und kann nur die Lautstärke lesen und setzen. `sudo heypi status` zeigt sie; `sudo heypi lautstaerke 30` setzt sie direkt über den Helfer und sagt, wie lange das gedauert hat.

## 10. Statuszeile (ab 0.2.11)

Unter der Lautstärke steht in der Web-App, wie es dem Pi geht: „Pi: Alles in Ordnung“ in Grün, sonst in Orange mit dem Grund oder in Rot, wenn er sich nicht mehr meldet. Antippen öffnet die Statusseite. Ab 0.2.13 zeigt sie dann auch die Werte dahinter: die letzten 24 Stunden, Auslastung, Internet, Dienste, Stabilität, Sicherungen und frühere Auffälligkeiten. Wer nur die Adresse kennt, sieht weiter nur die Zeile. Einrichtung und Grenzwerte: [status/README.md](../status/README.md).

- `sudo heypi update` trägt `https://status.pi.e-ip.eu` von selbst ein, sobald es die Seite gibt. `sudo heypi statusseite` zeigt, was eingetragen ist und was die Seite gerade sagt, `sudo heypi statusseite aus` schaltet die Zeile ab.
- Damit auch Rot zu sehen ist, merkt sich das Gerät die Oberfläche von HeyPi beim ersten Öffnen. Danach geht die Web-App auch auf, wenn der Pi aus ist oder das VPN fehlt. Solange der Pi antwortet, gilt immer seine Fassung.
- Für die Werte muss auch die Statusseite neu sein: einmal `bash ~/Claude/statusmonitor-einrichten.sh` (ohne sudo, Fassung 1.2; die Sicherungen ab 1.4, Neustarts und der Platz auf der USB-Platte ab 1.5). Nach `sudo heypi neuer-schluessel` gehen sie spätestens nach 2 Minuten wieder auf, ohne weiteren Handgriff.
- Sicherungen (ab Skript 1.4): Pi-Abbild und Kontakte mit Datum, Dauer und nächstem Termin, die laufende mit Fortschritt. Orange wird die Zeile, wenn eine scheitert, zu alt ist, ihre Zeitschaltung aus ist oder die USB-Platte fehlt. Der Melder liest nur, was die beiden Programme hinterlegen; die Platte weckt er nicht.
- HeyPi nicht erreichbar, aber die Zeile grün: Dem Pi geht es gut, nur dieses Gerät kommt nicht hin. Dann fehlt das Heimnetz oder das VPN.

## Im Betrieb

| Befehl | Wofür |
|---|---|
| `heypi status` (mit `sudo` ausführlicher) | läuft alles? was spielt? |
| `heypi auslastung` | wie stark der Pi arbeitet: CPU und Speicher je Dienst (HeyPi, Music Assistant, squeezelite, Monitor, Text-Ansicht, Rest mit den drei größten Programmen), Temperatur, Drosselung, Last – misst 1 Minute; `heypi auslastung 10` misst 10 Minuten, `30s` 30 Sekunden (ohne sudo) |
| `sudo heypi protokoll` | die letzten Zeilen von HeyPi, Music Assistant und squeezelite |
| `sudo heypi update` | neueste HeyPi-Fassung von GitHub (Prüfsumme wird geprüft) |
| `sudo heypi ma-update 2.x.y` | Music Assistant auf eine andere Fassung stellen |
| `sudo heypi smart-fades-aus` | Smart Fades wieder abschalten, falls Music Assistant es eingeschaltet hat |
| `sudo heypi neustart` | alles neu starten |
| `sudo heypi neuer-schluessel` | neuer Zugangsschlüssel (Kurzbefehl und Browser brauchen ihn dann neu) |
| `sudo heypi neuer-schluessel monitor` | neuer Monitor-Schlüssel (der Kiosk am Pi nimmt ihn beim nächsten Start) |
| `sudo heypi kalender` | Kalender-Adressen neu eintragen (`kalender pruefen` zeigt, was ankommt; `kalender aus` trägt aus) |
| `sudo heypi kalender farben ['Name=#RRGGBB; …'\|aus]` | Kalenderfarben wie in Google Kalender zeigen oder setzen |
| `sudo heypi monitor an` / `aus` | Monitor einrichten (Startmenü, Befehl `heypi-monitor`) / austragen |
| `heypi-monitor` / `heypi-monitor zu` | Monitor öffnen / schließen (ohne sudo, auch per SSH) |
| `heypi-monitor text` | die Woche als Text im Terminal (auch per `ssh -t`); `--einmal` gibt sie nur aus |
| `sudo heypi konsole` | Link und `adb`-Befehl für die Konsole am Fernseher ([FERNSEHER.md](FERNSEHER.md)) |
| `sudo heypi konsole ausblenden ['Name; …'\|aus]` | welchen Kalender langes OK an der Konsole aus- und einblendet |
| `sudo heypi wetter ['Ort Netz Breite Länge; …'\|aus]` | Orte für das Wetter unten in der Konsole zeigen oder setzen, mit dem Wetter je Ort |
| `sudo heypi statusseite [ADRESSE\|aus]` | Statuszeile der Web-App: Statusseite zeigen, setzen oder abschalten |
| `sudo heypi lautstaerke [N]` | Lautstärke des Pi zeigen oder auf N % setzen, mit Dauer |
| `sudo heypi powerline` | Powerline-Adapter am Pi: eingetragene Adresse, letzter Neustart samt Journal, Versionsfrage über Kabel und WLAN, was der Adapter beim letzten „Powerline und Pi“ abbekam (ändert nichts) |
| `sudo heypi powerline neustart` | den Adapter vom Terminal aus neu starten (wie „Nur Powerline“; eine SSH-Verbindung über das Kabel steht dabei etwa 10 Sekunden) |
| `sudo heypi powerline suchen` / `ADRESSE` / `aus` | Adresse des Adapters am Kabel suchen oder von Hand eintragen / den Knopf abschalten |
| `sudo systemctl restart heypi-lautstaerke` | Lautstärke-Helfer neu starten (macht auch `heypi neustart`) |

Regelmäßig: alle 180 Tage Apple Music in Music Assistant neu anmelden, einmal im Jahr `sudo heypi ma-schluessel`.

Entfernen: `sudo bash /opt/heypi/current/deploy/install.sh zurueck` – Schlüssel und Music-Assistant-Daten bleiben für eine neue Einrichtung. Mit `zurueck --alles` ist auch das weg. Die Pakete bleiben; den Befehl zum Entfernen zeigt das Skript.

## Was wo liegt

| Ort | Inhalt |
|---|---|
| `/opt/heypi/current` | das Programm (Verweis auf `releases/<Version>`, die letzten drei Fassungen bleiben) |
| `/etc/heypi/heypi.env` | Einstellungen und Schlüssel (nur root und HeyPi lesen) |
| `/var/lib/heypi/music-assistant` | Daten von Music Assistant |
| `/etc/containers/systemd/music-assistant.container` | Music Assistant als Dienst (Podman) |
| `/etc/systemd/user/heypi-squeezelite.service` | squeezelite als Benutzerdienst |
| `/etc/systemd/system/heypi-lautstaerke.service` | Lautstärke-Helfer (läuft als Desktop-Benutzer, Steckdose `/run/heypi-lautstaerke/socket`) |
| `/etc/nginx/sites-available/hey.pi.e-ip.eu` | nginx-Seite |
| `/var/log/heypi/einrichtung.log` | Protokoll der Einrichtung |
| `/usr/local/bin/heypi-monitor` | Befehl zum Öffnen und Schließen des Monitors |
| `/etc/systemd/system/heypi-neustart.path` und `.service` | Knopf „Powerline und Pi“ (ohne Adapter „Pi neu starten“): HeyPi legt `/run/heypi/neustart` an, der Dienst schickt dem Adapter „neu starten“ (als nobody, darf nur rohe Netzwerk-Rahmen schicken, höchstens 10 Sekunden) und startet dann den Pi neu |
| `/etc/systemd/system/heypi-powerline.path` und `.service` | Knopf „Nur Powerline“: HeyPi legt `/run/heypi/powerline` an, der Dienst (root, darf nur rohe Netzwerk-Rahmen schicken) startet den Adapter neu |
| `/var/lib/heypi-powerline/stand.json` | wie der letzte Powerline-Neustart lief oder läuft (liest HeyPi für die Web-App; ohne die Adresse des Adapters) |
| `~/.config/heypi/monitor-adresse` | Adresse samt Monitor-Schlüssel für den Kiosk (nur für den Benutzer lesbar) |
| `~/.local/share/applications/heypi-monitor.desktop` | Eintrag „HeyPi-Monitor“ im Startmenü (legt `heypi monitor an` an, nur mit Chromium) |
| `~/.local/share/applications/heypi-monitor-text.desktop` | Eintrag „HeyPi-Monitor (Text)“ im Startmenü (öffnet das Terminal mit `heypi-monitor text`) |
| `/opt/heypi/current/server/heypi-monitor-text.mjs` | die Text-Ansicht (Node, läuft als der Benutzer, der sie öffnet) |
| `/opt/heypi/current/tv/heypi-konsole.apk` | die TV-App zum Nachinstallieren unter `https://hey.pi.e-ip.eu/heypi.apk` (holt die Einrichtung vom Release dazu; fehlt sie: `sudo heypi update <Version>`) |
| `~/.config/heypi-kiosk` | eigenes Chromium-Profil des Kiosks |

## Wenn es hakt

| Zeichen | Abhilfe |
|---|---|
| „Music Assistant ist noch nicht eingerichtet“ | Schritt 3; Frist verpasst: `sudo heypi neustart` |
| „Ich finde den Lautsprecher 1337-Pi nicht …“ | `heypi status`: läuft squeezelite? Ist der Anbieter Squeezelite in Music Assistant an? |
| „Music Assistant lässt mich nicht rein …“ | Schlüssel abgelaufen: `sudo heypi ma-schluessel` |
| „Dazu habe ich nichts gefunden …“ | Apple Music in Music Assistant neu anmelden; Sender brauchen den Anbieter Radio Browser |
| kein Ton, obwohl „spielt“ | Lautstärke am Monitor; Ausgabegerät im Desktop (Lautsprecher-Symbol) auf die Klinke stellen |
| Web-App lädt nicht | Heimnetz oder VPN? DNS-Rebind-Ausnahme (Schritt 5)? `heypi status` |
| Monitor: „Kein Kalender eingetragen“ | `sudo heypi kalender` |
| Monitor: „Kalender-Adresse gilt nicht mehr (HTTP 404)“ | Die Privatadresse wurde bei Google zurückgesetzt: neue kopieren, `sudo heypi kalender` |
| Monitor: „Diesem Bildschirm fehlt der Schlüssel“ | `sudo heypi monitor an`, dann `heypi-monitor zu` und `heypi-monitor`, oder den Monitor-Link aus `sudo heypi schluessel` öffnen |
| Abgelehnte Termine erscheinen nicht durchgestrichen | Bei Google-Kalendern erkennt HeyPi die Absage von selbst, auch in weiteren Kalendern (seit 0.2.18; vorher nur im Hauptkalender): `sudo heypi update`. Bei anderen Kalendern die eigene Adresse in `/etc/heypi/heypi.env` als `HEYPI_KALENDER_ICH=…` eintragen, `sudo systemctl restart heypi` |
| „Die Lautstärke des Pi kann ich gerade nicht ändern“ | `sudo heypi lautstaerke 30` zeigt Fehler und Dauer; Helfer neu starten: `sudo systemctl restart heypi-lautstaerke`; Protokoll: `journalctl -u heypi-lautstaerke` |
| Unter „Neustart“ steht nur „Pi neu starten“ | Die Einrichtung hat keinen Adapter am Kabel gefunden (hing er gerade?): `sudo heypi powerline suchen` |
| HeyPi nicht erreichbar, der Adapter hängt | Im Notweg hat der Pi nur die .142, `hey.pi.e-ip.eu` zeigt auf die .42: per SSH an die .142 und `sudo heypi powerline neustart`, oder über die Fritzbox |
| „Der Powerline-Adapter antwortet nicht …“ | Weder über das Kabel noch über WLAN und Fritzbox: Meist ist die Strecke über die Stromleitung getrennt und kommt von selbst wieder, sonst hat er keinen Strom. `sudo heypi powerline` fragt noch einmal nach |
| „… ist nicht angelaufen“ oder „Vom Pi kommt keine Rückmeldung …“ | `sudo heypi powerline` zeigt den letzten Lauf aus dem Journal; `systemctl status heypi-powerline.path` |
| Pi wirkt träge, Ton setzt aus | `heypi auslastung 10` während es passiert: Wer rechnet? Wird es zu heiß (ab 80 °C bremst der Pi)? Meldet „Drosselung“ Unterspannung, ist das Netzteil zu schwach |
| Musik zu leise, obwohl der Pi laut steht | in Music Assistant den Lautsprecher „1337-Pi“ auf 100 % (HeyPi macht das beim nächsten „spiel …“ oder „weiter“ selbst) |
