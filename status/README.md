# Statusmonitor

Eine Zeile, die sagt, wie es dem Pi geht – auch dann, wenn er weg ist:

- **grün:** Alles in Ordnung
- **orange:** Der Pi meldet sich, aber etwas stimmt nicht, z. B. „Kabel gestört, läuft über WLAN“
- **rot:** Seit 6 Minuten keine Meldung, „Nicht erreichbar seit 17:05 Uhr“

Sie steht auf `https://status.pi.e-ip.eu`, als RSS-Feed unter `https://status.pi.e-ip.eu/?feed` und in der Web-App von HeyPi unter der Lautstärke. Antippen öffnet die Seite, und dann zeigt sie auch die [Werte dahinter](#einblicke).

```
Pi: statusmelder ── alle 2 Minuten, HTTPS ──► lima-city: melden.php ─► daten/stand.json
    (Benutzerdienst, ohne sudo)                          index.php ──┬─► Seite mit einer Zeile, über HeyPi mit Einblicken
                                                                     ├─► ?json ─► Web-App von HeyPi
                                                                     └─► ?feed ─► Feedreader
```

Der Pi meldet sich selbst. Umgekehrt geht es nicht: Der Webspace kommt nicht ins Heimnetz, und eine Portfreigabe soll es nicht geben.

## Wann es orange wird

Gedeutet wird auf der Statusseite (`web/kern.php`, Grenzen ganz oben), der Pi schickt nur Werte.

| Bereich | Orange, wenn … |
|---|---|
| Internet | der Wächter `internetstabilitaet` im Notweg (WLAN) oder bei Vodafone ist, nicht läuft, oder in den letzten 6 Stunden 3 oder mehr Störungen gesehen hat (was binnen 5 Minuten aufeinander folgt, zählt als eine; Hochfahren zählt nicht) |
| Stabilität | ein Dienst fehlt (HeyPi, Music Assistant, Lautsprecher, Drucker, Webserver, Kontakte, Mail-Abgleich, Dateifach) oder ein anderer ausgefallen ist; der Pi ohne sauberes Herunterfahren neu gestartet hat (12 Stunden lang); SD-Karte oder USB-Platte in den letzten 24 Stunden Fehler gemeldet haben (Aussetzer der Platte während einer Sicherung zählen nicht, siehe unten); Unterspannung aufgetreten ist |
| Auslastung | die Last über 15 Minuten alle Kerne füllt, der Pi drei Meldungen lang 80 °C oder mehr hat, weniger als 8 % Arbeitsspeicher, 1,5 GB auf der SD-Karte oder 25 GB auf der USB-Platte frei sind (ein Pi-Abbild braucht rund 20 GB) |
| Sicherungen | das Pi-Abbild gescheitert oder abgebrochen ist, es noch keins gibt oder das neueste gute älter ist als sein Abstand plus 2 Tage (bei 7 Tagen also 9); die Kontakte-Sicherung gescheitert ist, ihre Kopie auf die Platte gescheitert ist oder sie seit 49 Stunden nicht lief; BackupDrive gescheitert ist (bis ein Lauf gelingt), seit 49 Stunden keinen neuen Stand hat, noch keinen hat oder nicht mehr bei Microsoft angemeldet ist; das neueste vollständige Archiv der Websites zehn Tage oder älter ist oder es noch keins gibt (ein einzelner gescheiterter oder unvollständiger Versuch davor ist kein Alarm); der neueste vollständige Stand der Google-Kalender 40 Tage oder älter ist oder es noch keinen gibt (ebenso); eine der Zeitschaltungen von Pi-Abbild, Kontakten und BackupDrive aus ist; die USB-Platte nicht angeschlossen oder nicht eingehängt ist. Eine laufende Sicherung ist kein Alarm |

Fehlt ein einzelner Wert, ist das kein Alarm. In den ersten 10 Minuten nach dem Start dürfen Dienste noch fehlen.

## Einblicke

Wer aus HeyPi kommt, sieht unter der Zeile auch die Werte dahinter:

- **Letzte 24 Stunden:** die Temperatur als Kurve (alle 10 Minuten der höchste Wert), darunter der Weg ins Internet. Kabel ist eine Linie, WLAN und Vodafone stehen als Block heraus, „keine Meldung“ ist ein leerer Kasten, eine kurze Störung ein Punkt, ein Neustart ein Strich über das Band (nach einem unerwarteten Ende orange). Die Legende darunter nennt alles, was zu sehen ist; ein „unbekannt“ unter 10 Minuten nennt sie so wenig wie die Zeile darüber. Finger, Maus oder Pfeiltasten zeigen die Werte zu einer Zeit: Die Überschrift wird dann zum Zeitfenster („Heute, 12:00–12:10 Uhr“), in den Zeilen stehen nur die Werte, und was in dem Fenster geschah, mit seiner eigenen Zeit („Neustart 12:03–12:05 Uhr“).
- **Auslastung:** Temperatur, Prozessor, Arbeitsspeicher, SD-Karte und USB-Platte (solange sie eingehängt ist), je mit einem Balken bis zur Grenze, die Speicher mit „… GB frei“
- **Internet:** Kabel, WLAN oder Vodafone und seit wann, dazu Störungen in 6 Stunden und wann die letzte war
- **Dienste:** welche der acht laufen, nur Dauerdienste. Das Dateifach sind am Pi zwei Benutzerdienste, `onedrive` (Abgleich mit OneDrive) und `dateifach` (Upload nach datein.e-ip.eu und druck.e-ip.eu): grün nur, wenn beide laufen, sonst steht da, welcher nicht (Florian, 23.12.2026: zum Prüfen reiche ihm OneDrive; beide, damit ein stehender Upload nicht erst in der Schule auffällt)
- **Stabilität:** Laufzeit, Strom, Fehler an SD-Karte und USB-Platte
- **Sicherungen:** Pi-Abbild (wann zuletzt, wie lange, wann das nächste; während eines Laufs der Schritt mit Fortschrittsbalken), Kontakte (wann, wie viele Karten, ob auch auf der Platte), direkt darunter BackupDrive (wann zuletzt, wie viele Karten in OneDrive, wie viele Stände; zusammengeschrieben, Florian, 23.12.2026), darunter die Websites (wann das neueste vollständige Archiv entstand, wie groß, wie viele Datenbanken und Dateien darin sind, wie viele Stände, wie der letzte Versuch ausging, wann das nächste kommt; Florian, 24.12.2026), darunter die Google-Kalender (wann der neueste vollständige Stand geholt wurde, wie viele Kalender und Einträge er hat, wie viele Stände, wie der letzte Versuch ausging, ob die Zeitschaltung von `kalender-sicherung` an ist, wann der nächste kommt; Florian, 24.12.2026) und ob die USB-Platte da ist. Wo man bei einem Fehler nachsieht, steht als eigene Zeile darunter. Im Tagesverlauf steht eine schmale Spur dazu, sobald in den 24 Stunden ein Pi-Abbild lief
- **Frühere Auffälligkeiten:** die letzten sechs mit Beginn und Dauer

Außer dem Verlauf ist das die letzte Meldung. Markiert ist, was über seiner Grenze liegt; bei grüner Zeile ist nichts markiert. Ist der Pi weg, stehen dort blass die letzten Werte vor dem Ausfall. Die Seite holt sich jede Minute die neue Fassung, solange sie zu sehen ist.

Den Verlauf führt die Statusseite selbst (`tag` in `daten/stand.json`, ein paar Kilobyte). Wann der Weg gewechselt hat und wann eine Störung begann, weiß der Wächter auf die Sekunde genau, der Pi schickt es mit. Beim ersten Mal kommt der Weg der letzten Stunden aus dem Verlauf der Zeile; die Temperaturkurve braucht einen Tag, bis sie voll ist.

Einen Neustart erkennt die Statusseite an der Kennung des Starts (`start`, die ersten 8 Zeichen von `/proc/sys/kernel/random/boot_id`): Ändert sie sich, war dazwischen einer. Wann der Pi startete, sagt seine Laufzeit (die Meldung, die am schnellsten ankam, zählt). Fuhr er sauber herunter, merkt sich der Melder die Uhrzeit dazu und schickt, sobald die Uhr nach dem Start wieder gestellt ist (`/run/systemd/timesync/synchronized`), wie lange er aus war (`aus_dauer`). Im Band steht der Neustart vom Herunterfahren, bis der Wächter den Weg wieder kennt, höchstens bis 10 Minuten nach dem Start; was der Wächter in der Zeit nicht weiß, heißt nicht mehr „unbekannt“. Nach einem Absturz oder Stromausfall beginnt er beim Start, davor war Stille.

Aufbereitet und gezeichnet wird in `web/einblicke.php`. Steuern lässt sich von hier nichts: Der Webspace kommt nicht ins Heimnetz.

## Sicherungen

Die Sicherungen gehören zu anderen Programmen (`pi-abbild`, `kontakte-sicherung`, BackupDrive); der Melder liest nur, was sie für andere Programme hinterlegen, und braucht dafür kein sudo:

- Pi-Abbild: `/var/lib/pi-abbild/zustand` (`GUT_1`/`GUT_2`, `ERGEBNIS`, `ZEIT`, `DAUER`, `MELDUNG`), `/etc/pi-abbild.conf` (`ABSTAND_TAGE`, `PLATTE`, `PLATTE_UUID`), der Fortschritt aus `/run/pi-abbild/schritt`, dazu `pi-abbild.timer` und die Dienste `pi-abbild@jetzt` und `pi-abbild@faellig` in systemd. Als laufend zählt eine Sicherung nur, wenn `laeuft` im Zustand steht und einer der Dienste aktiv ist: Die tägliche Kontrolle um 12:40 Uhr startet denselben Dienst und hört meist gleich wieder auf.
- Kontakte: `/var/log/kontakte-sicherung.status`, `kontakte-sicherung.timer` und `.service`.
- BackupDrive (seit 23.12.2026, aus dem Fernwartungs-Chat): täglich um 12:35 Uhr eine vCard-Datei mit allen Kontakten nach OneDrive `/Backup/Kontakte`. Gelesen werden die Benutzereinheiten `backupdrive.timer` und `backupdrive.service` (`systemctl --user show`), die Namen der Stände in `~/.local/share/backupdrive/Backup/Kontakte` (`kontakte-JJJJ-MM-TT.vcf`, geöffnet wird keiner) und ob `~/.config/backupdrive/refresh_token` eine Datei mit Inhalt ist (gelesen wird sie nie). Wann ein Lauf endete, steht in `InactiveEnterTimestamp`, ob er gelang, in `Result`; `ExecMainExitTimestamp` taugt nicht, weil das Hochladen (ExecStart) gar nicht startet, wenn schon das Bauen (ExecStartPre) scheitert, und dort dann die Zeit des Laufs davor stünde. Ob es beim Bauen oder beim Hochladen scheiterte, zeigt `ExecMainStartTimestamp`. Die Kartenzahl schreibt das Bauprogramm ins Journal („kontakte-….vcf: 870 Karten, …“); der Melder liest sie je gelungenem Lauf einmal (`journalctl --user -u backupdrive.service` für die Zeit dieses Laufs). Beim Neustart des Pi vergisst systemd den letzten Lauf; der Melder merkt sich darum Ende, Ergebnis, den letzten guten Lauf und dessen Kartenzahl in `~/.local/state/statusmelder/backupdrive.json`. Ein Fehlschlag bleibt so stehen, bis ein Lauf gelingt. Weiß er gar nichts, gilt der neueste Stand im Ordner.
- Die Websites (seit 24.12.2026, aus dem BackupDrive-Chat): `backupdrive-websites` baut einmal pro Woche im Lauf von BackupDrive ein Archiv der Websites bei lima-city (`~/.local/share/backupdrive/Backup/Websites/websites-JJJJ-MM-TT.zip`, eine weitere ExecStartPre-Zeile), nach dem Hochladen prüft `backupdrive-websites pruefen` (ExecStartPost), ob das neueste vollständige höchstens zehn Tage alt ist. Gelesen werden die Namen und Größen der Archive (vollständig sind nur die ohne `-unvollstaendig`, die Tage zählen nach dem Datum im Namen wie bei `backupdrive-websites`; geöffnet wird keins) und aus `~/.local/state/backupdrive/websites.json` das Ergebnis des letzten Versuchs, seine Zeit, welches Archiv er baute und wie viele Datenbanken, Dateien und Lücken es hat. Die Texte der Lücken, Hinweise und Meldungen bleiben am Pi, darin stehen Ordner und Datenbanken. Für BackupDrive heißt das: Scheiterte der Bau und hat `backupdrive-websites` in dieser Zeit „gescheitert“ vermerkt, scheiterte der Lauf an den Websites (Schritt `websites`). Endete das Hochladen gut (`ExecMainStatus` 0) und meldete erst die Prüfung danach einen Fehler, sind die Kontakte oben: Der Lauf zählt als gut, das zu alte Archiv zeigt der Eintrag „Websites“.
- Die Google-Kalender (seit 24.12.2026, aus dem BackupDrive-Chat): `kalender-sicherung` (Systemdienst als root, täglich um 12:31 Uhr) holt einmal im Monat je Kalender eine ICS-Datei nach `/var/backups/kalender` und vermerkt den Versuch in `stand.json` (lesbar für root und den Pi-Benutzer); `backupdrive-kalender` übernimmt den Stand im Lauf von BackupDrive nach `~/.local/share/backupdrive/Backup/Kalender/JJJJ-MM-TT/`, nach dem Hochladen prüft `backupdrive-kalender pruefen`, ob der neueste vollständige höchstens 40 Tage alt ist. Gelesen werden die Namen der Ordner (vollständig sind nur die ohne `-unvollstaendig`, die Tage zählen nach dem Datum im Namen wie bei `backupdrive-kalender`), im neuesten Namen und Größen der Kalenderdateien (geöffnet wird keine) und aus `stand.json` Ergebnis und Zeit des letzten Versuchs, von welchem Tag der Stand ist, ob vollständig, wann geholt, je Kalender Datei, Größe und Einträge, wie viele fehlten; dazu `kalender-sicherung.timer`. Uhrzeit, Kalender und Einträge stehen nur da, wenn der Vermerk genau den Stand in BackupDrive beschreibt (gleicher Tag, dieselben Dateien mit derselben Größe). Die Namen der Kalender, die Texte der Lücken, Hinweise und Meldungen und die Fingerabdrücke der Adressen bleiben am Pi. `kalender-sicherung.service` steht nach einem gescheiterten oder unvollständigen Versuch bis zum nächsten auf „failed“; als ausgefallener Dienst zählt das nicht.
- Uhrzeiten von Websites und Kalendern meldet der Melder ab 1.7 ab der Mitte ihrer Minute. Lag ein Zeitpunkt in der letzten Sekunde einer Minute, sprang die gezeigte Uhrzeit sonst je nach Laufzeit der Meldung zwischen zwei Minuten (24.12.2026: 13:43 und 13:44 Uhr).
- Platte: ob unter `PLATTE` etwas eingehängt ist (`/proc/self/mountinfo`) und ob die Platte mit dieser Kennung steckt (`/dev/disk/by-uuid`). Die Platte selbst fasst der Melder nicht an, sie soll schlafen. Größe und freien Platz fragt er nur das Dateisystem (`stat --file-system`, statfs, höchstens 5 Sekunden): Das weiß der Kernel, ohne die Platte zu wecken. Ob das stimmt, prüft das Einrichtungsskript mit `statusmelder platte-pruefen` an den Zählern des Geräts (`/sys/dev/block/…/stat`). Weckt die Abfrage die Platte doch, legt das Skript `~/.config/statusmelder/ohne-platte` an, und der Melder lässt den Platz weg. Dasselbe, solange die Prüfung nicht ging (Platte nicht eingehängt oder gerade beschäftigt): Ungeprüft könnte der Melder sie sonst alle 2 Minuten wecken, auch nachts. Ein späterer Lauf des Skripts prüft neu.

Zur Statusseite gehen nur Zahlen und Stichworte: warum ein Lauf gescheitert ist, als Stichwort (`platte`, `karte`, `kopieren` …, bei BackupDrive `bauen`, `websites` oder `hochladen`), nie die Meldung selbst, weil darin Pfade stehen können; der Schritt nur in genau der Form, die `pi-abbild` schreibt. Von BackupDrive keine Dateinamen, nur wie viele Stände und Karten; von den Websites nur Zahlen (Tage, Alter, Größe, Stände, Datenbanken, Dateien, Lücken) und das Ergebnis des letzten Versuchs (`vollstaendig`, `unvollstaendig`, `gescheitert`); von den Kalendern ebenso nur Zahlen (Tage, Alter, Stände, Kalender, Einträge, fehlende Kalender), das Ergebnis und ob die Zeitschaltung an ist, keine Namen.

Die USB-Platte schläft 10 Minuten nach dem Anlaufen ein, auch mitten in einer Sicherung; der Kernel setzt sie dann zurück und meldet manchmal einen Lesefehler. Was in einer Sicherung (bis 5 Minuten danach) so ankommt, zählt als Aussetzer und steht unter Stabilität, die Zeile bleibt grün. Fehler außerhalb davon und während eines abgebrochenen Laufs bleiben Fehler.

## Öffentlich ist nur die Zeile

Die Seite hat kein Passwort, damit HeyPi und Feedreader die Zeile lesen können. Ohne Schlüssel zeigt sie nur die Zeile und im Feed ihren Verlauf, keine Adressen, Namen oder Messwerte.

Den Schlüssel für die Einblicke bringt der Link aus HeyPi mit:

1. HeyPi leitet ihn aus seinem Zugangsschlüssel ab (`packages/core/src/insights.ts`). Der Zugangsschlüssel selbst kommt nie zum Webhoster, und zurückrechnen lässt er sich nicht.
2. Im Link steht er hinter dem `#`. Diesen Teil schickt der Browser nicht mit, er landet also in keinem Protokoll. `web/einblicke.js` nimmt ihn aus der Adresszeile, merkt ihn sich im Browser und schickt ihn im Kopf `X-Einblicke-Schluessel`.
3. Auf dem Webspace liegt nur sein SHA-256-Wert. Den holt sich der Melder von HeyPi (`GET /api/statusseite`, antwortet nur auf dem Pi selbst) und schickt ihn mit jeder Meldung. Nach `sudo heypi neuer-schluessel` gilt also spätestens nach 2 Minuten der neue, und alte Links öffnen nur noch die Zeile.

Melden kann nur, wer den Meldeschlüssel hat: Er liegt auf dem Pi in `~/.config/statusmelder/kopf`, auf dem Webspace nur sein SHA-256-Wert.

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
3. HeyPi ab 0.2.11 trägt die Statusseite beim nächsten `sudo heypi update` selbst ein. Von Hand: `sudo heypi statusseite https://status.pi.e-ip.eu`, abschalten mit `aus`. Die Einblicke brauchen HeyPi ab 0.2.13 und das Skript ab Fassung 1.2 (die letzten 24 Stunden ab 1.3, die Sicherungen ab 1.4, Neustarts und der Platz auf der USB-Platte ab 1.5, Dateifach und BackupDrive ab 1.6, die Websites ab 1.7, die Kalender ab 1.8); die Reihenfolge ist egal.

Nachsehen: `bash ~/Claude/statusmonitor-einrichten.sh stand`. Zurück: dasselbe mit `zurueck`.

## Prüfen

Läuft ab PHP 7.4, geprüft mit 7.4, 8.1 (so steht der Webspace am 19.12.2026), 8.3 und 8.5.

```sh
php status/test/kern.test.php
python3 status/test/test_statusmelder.py
npm run build && npm run e2e -- einblicke.spec.ts     # HeyPi, Link und echte Seite zusammen im Browser
```
