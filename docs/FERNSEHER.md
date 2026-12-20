# HeyPi auf dem Fernseher (Chromecast mit Google TV, Fire TV)

Die **Konsole** (`/konsole`) zeigt den Kalender als Text, wie die Text-Ansicht am Pi (`heypi-monitor text`), nur größer und für die Fernbedienung gemacht, darunter das Wetter am Ort des Fernsehers. Die kleine App **HeyPi** zeigt am Chromecast oder an einem Fire TV Stick nur diese Seite im Vollbild. Der Pi schickt nur die Daten, gestreamt wird nichts. Das WLAN am Pi braucht es nicht: Der Pi hängt per Kabel an der Fritzbox, der Chromecast in ihrem WLAN – beide sind im selben Heimnetz.

## Tasten

| Taste | Wirkung |
|---|---|
| ← / → | eine Woche zurück oder vor |
| ↑ / ↓ | drei Zeilen hoch oder runter |
| OK kurz | Kalender neu laden (der Pi holt höchstens alle 30 Sekunden neu von Google), dazu das Wetter vom Pi |
| OK lang (ab 0,6 Sekunden) | den Kalender aus `sudo heypi konsole ausblenden` aus- oder wieder einblenden |
| Zurück | zwischen Woche und Liste wechseln, dabei zu heute |
| Haus | die App verlassen |

Nach 10 Minuten ohne Taste springt die Konsole zurück zu heute. Unten links steht das Wetter am Ort des Fernsehers (oder kurz eine Meldung): jetzt, Warnungen des Deutschen Wetterdienstes, heute und morgen, etwa „Bamberg 5°, bedeckt · Warnung: Frost · heute 1 bis 6° · morgen 1 bis 4°, bedeckt“. Ist die Zeile zu kurz (in der Liste), fällt zuerst Nebensächliches weg: °C, die Lage von jetzt, Uhrzeiten, der Ortsname. Welcher Ort gilt, erkennt der Pi am Netz, aus dem der Fernseher fragt (`sudo heypi wetter`, siehe [EINRICHTUNG.md](EINRICHTUNG.md)). Unten rechts „Stand 14:27“: So alt ist der Kalender. Ein ausgeblendeter Kalender steht blass ganz vorn in der Legende („□ ohne Work & Family“). Das merkt sich der Fernseher auch über einen Neustart hinweg. Ein Termin, der auch in einem sichtbaren Kalender steht, bleibt sichtbar.

Am Rechner geht die Konsole auch im Browser: `https://hey.pi.e-ip.eu/konsole#token=…` (Link aus `sudo heypi konsole`), Esc oder die Rücktaste statt Zurück, Enter statt OK.

## Einmal einrichten

Alles geht im Terminal am Pi (direkt oder per SSH) und mit der Fernbedienung. Einen Laptop braucht es nicht.

### 1. Auf dem Pi

HeyPi muss mindestens Fassung 0.2.14 haben (`sudo heypi update`). Dann:

```sh
sudo heypi konsole ausblenden 'Work & Family'
sudo heypi konsole
```

Für das Wetter unten einmal `sudo heypi wetter '…'` mit den Orten und Netzen der Wohnungen (ab 0.2.14, siehe [EINRICHTUNG.md](EINRICHTUNG.md)). Die erste Zeile oben legt fest, welchen Kalender langes OK schaltet. Mehrere Kalender trennt ein Semikolon. Die Namen schreibst du wie in Google Kalender. Der Befehl zeigt danach, welcher Name zu welchem Kalender passt. Die zweite Zeile zeigt den Link mit dem Monitor-Schlüssel und den fertigen `adb`-Befehl für Schritt 5. Den Schlüssel nicht weitergeben, auch nicht in einen Chat. Ist das passiert: `sudo heypi neuer-schluessel monitor`, das zeigt dieselben Zeilen mit dem neuen Schlüssel.

Dazu einmal adb (aus Debian, kann das Koppeln ab Android 11):

```sh
sudo apt update && sudo apt install adb
```

Die App selbst legt `sudo heypi update` auf den Pi, mit geprüfter Prüfsumme: `/opt/heypi/current/tv/heypi-konsole.apk`.

### 2. Am Chromecast: Entwickleroptionen freischalten

Einstellungen → System → Info → siebenmal auf „Android TV OS-Build“ drücken (die Zeile mit der langen Nummer aus Buchstaben, Ziffern und Punkten), bis „Du bist jetzt Entwickler“ erscheint. Auf derselben Seite stehen Modell und Android-Version. Nicht auf die Version drücken: Dort startet nur das Osterei von Android, bei Android 14 eine Raumsonde zwischen Sternen – mit Zurück wieder weg.

### 3. Am Chromecast: Kabelloses Debugging

Seit Android 14 (auf dem Chromecast mit Google TV seit 2025) öffnet „USB-Debugging“ keinen Zugang übers Netz mehr. Stattdessen:

1. Einstellungen → System → Entwickleroptionen → „Kabelloses Debugging“ („Wireless debugging“) einschalten und für dieses WLAN zulassen („Allow wireless debugging on this network?“ → „Allow“). Unter „IP-Adresse und Port“ („IP address and port“) steht eine Adresse mit Port, etwa `192.168.137.24:40463`: die *Verbinden-Adresse*.
2. „Gerät mit Kopplungscode koppeln“ („Pair device with pairing code“) wählen. Es erscheinen ein sechsstelliger Code und die *Koppel-Adresse* mit einem anderen Port. Den Bildschirm offen lassen.

Die Menünamen können je nach Fassung leicht abweichen. Kabelloses Debugging geht nur im WLAN, nicht an einem LAN-Adapter.

**Noch Android 12** (kein „Kabelloses Debugging“): „USB-Debugging“ einschalten, die IP-Adresse unter Einstellungen → Netzwerk und Internet → das WLAN nachsehen. In Schritt 4 dann nur `adb connect 192.168.137.XX:5555` und am Fernseher „Immer von diesem Computer zulassen“ → OK.

### 4. Auf dem Pi: koppeln und verbinden

```sh
adb pair 192.168.137.57:37099      # Koppel-Adresse, dann den Code eintippen
adb connect 192.168.137.57:41567   # Verbinden-Adresse
```

`adb pair` meldet „Successfully paired“, `adb connect` meldet „connected to …“. Gekoppelt wird nur einmal: Der Pi steht danach am Chromecast unter „Gekoppelte Geräte“. Der Port der Verbinden-Adresse wechselt aber jedes Mal, wenn Kabelloses Debugging neu angeht.

### 5. Installieren und starten

```sh
adb install /opt/heypi/current/tv/heypi-konsole.apk
adb shell am start -S -n eu.e_ip.heypi/.KonsoleActivity -d 'https://hey.pi.e-ip.eu/konsole#token=…'
```

Fragt der Fernseher nach Play Protect: installieren lassen. Die zweite Zeile kopierst du fertig aus `sudo heypi konsole`. Sie übergibt der App einmal den Schlüssel, danach merkt ihn sich die Seite. Jetzt erscheint die Woche. (`-S` beendet die App vorher, falls sie schon offen ist. Bis HeyPi 0.2.14 zeigt `sudo heypi konsole` die Zeile ohne `-S`: Dann übernimmt eine schon offene App den Schlüssel nicht und meldet „Kein Schlüssel“ – vorher `adb shell am force-stop eu.e_ip.heypi`.)

### 6. Aufräumen

- Auf dem Pi `adb kill-server`, sonst läuft der adb-Dienst weiter.
- Am Chromecast „Kabelloses Debugging“ (bzw. „USB-Debugging“) wieder ausschalten.
- Die App heißt **HeyPi** und steht unter den Apps von Google TV.

Vom Laptop aus geht es genauso. Unter Windows: „SDK Platform-Tools“ von https://developer.android.com/tools/releases/platform-tools laden und entpacken, im Ordner eine PowerShell öffnen und `.\adb.exe` statt `adb` schreiben. Die APK dann vom Release auf GitHub laden.

## Fire TV

Ab Fassung 0.2.12 steht die App auch auf einem Fire TV Stick mit Fire OS in der App-Liste, etwa dem Fire TV Stick 4K Max der 2. Generation (Fire OS 8). Sticks mit Vega OS nehmen keine fremden Apps an. Ausprobiert an einem Fire TV Stick 4K Max im gekoppelten Heimnetz: vom Pi aus installiert, die Konsole läuft. Die Tasten sind dort noch nicht geprüft.

Steht der Stick im anderen Heimnetz (Bamberg), kommt die Konsole über die Kopplung der beiden Fritzboxen. Ist die Kopplung weg, meldet die App „HeyPi ist nicht erreichbar“ und versucht es alle 30 Sekunden neu. Unten steht das Wetter des Orts, zu dessen Netz der Stick gehört.

1. Am Stick: Einstellungen → Mein Fire TV → Info → siebenmal OK auf den Gerätenamen (etwa „Fire TV Stick 4K Max“), bis die Entwickleroptionen frei sind. Dann Mein Fire TV → Entwickleroptionen → „ADB-Debugging“ einschalten. Die IP-Adresse steht unter Mein Fire TV → Info → Netzwerk (am LAN-Adapter eine andere als im WLAN).
2. Auf dem Pi (aus dem anderen Heimnetz per `ssh q0ochen@192.168.137.42`):

   ```sh
   adb connect 192.168.178.XX:5555
   ```

   Der Stick fragt, ob er USB-Debugging zulassen soll: „Immer von diesem Computer zulassen“ anhaken, dann OK. Bis dahin meldet `adb connect` „failed to authenticate“. Koppeln mit Code braucht es beim Fire TV nicht.
3. Installieren und starten wie in Schritt 5, aufräumen wie in Schritt 6 (am Stick „ADB-Debugging“ aus).

`adb connect` kommt über die Kopplung durch. Klappt es einmal nicht, geht es vom Laptop im selben Netz wie der Stick (siehe Ende von Schritt 6). Meldet die App „nicht erreichbar“, obwohl die Kopplung steht: in der Fritzbox dieses Netzes `hey.pi.e-ip.eu` bei den DNS-Rebind-Ausnahmen eintragen.

## Neue Fassung der App

Meist ist keine nötig: Die Seite kommt vom Pi und wird mit jedem HeyPi-Update neu – so kam auch das Wetter. Eine neue App braucht es nur, wenn die Versionshinweise sie nennen. `sudo heypi update` legt sie dann auf den Pi, unter `https://hey.pi.e-ip.eu/heypi.apk`.

**Mit festem Signaturschlüssel** (siehe unten) geht das ohne Debugging, mit der kostenlosen App „Downloader“ von AFTVnews (Amazon Appstore, Google Play):

1. Downloader installieren und einmal erlauben, Apps zu installieren: am Fire TV unter Mein Fire TV → Entwickleroptionen → Apps unbekannter Herkunft, am Chromecast unter Einstellungen → Apps → Sicherheit und Einschränkungen → Unbekannte Quellen. Die Namen können je nach Fassung abweichen.
2. In Downloader `https://hey.pi.e-ip.eu/heypi.apk` eingeben, laden lassen, „Installieren“. Schlüssel und ausgeblendeter Kalender bleiben.

**Ohne festen Signaturschlüssel** (so baut GitHub die App, solange keiner hinterlegt ist) passt eine neue Fassung nicht über die alte; Downloader meldet dann „App nicht installiert“. Dann per adb: am Chromecast Kabelloses Debugging einschalten und `adb connect` mit der neuen Verbinden-Adresse (koppeln nicht noch einmal), am Fire TV „ADB-Debugging“ einschalten und `adb connect IP:5555`. Dann `adb uninstall eu.e_ip.heypi` und Schritt 5 ganz. Der Fernseher vergisst dabei den Schlüssel und den ausgeblendeten Kalender. Mit festem Schlüssel genügt per adb `adb install -r /opt/heypi/current/tv/heypi-konsole.apk` – alles bleibt.

## Fester Signaturschlüssel

Damit eine neue Fassung über die alte passt, signiert GitHub die App mit einem Schlüssel, der in den Secrets des Repos liegt. Ins Repo gehört er nicht. Einmal auf dem Pi im Terminal, ohne sudo (openssl ist dort schon drauf, Java braucht es nicht). Jede Zeile einzeln einfügen – die erste fragt zweimal nach einem Passwort und würde sonst die nächste Zeile als Passwort lesen:

```sh
cd ~ && (umask 077; openssl req -x509 -newkey rsa:3072 -noenc -keyout - -out - -days 10000 -subj "/CN=HeyPi-Konsole" | openssl pkcs12 -export -name heypi -out heypi-konsole.p12)
```

```sh
base64 -w0 ~/heypi-konsole.p12; echo
```

Der private Schlüssel landet dabei nur verschlüsselt auf der Karte. Die zweite Zeile gibt eine lange Zeile aus; am bequemsten kopiert man sie am Desktop des Pi oder per SSH vom Laptop. Sie kommt in GitHub unter Repo → Settings → Secrets and variables → Actions → New repository secret (`https://github.com/q0ochen/HeyPi/settings/secrets/actions/new`):

| Secret | Inhalt |
|---|---|
| `KONSOLE_KEYSTORE_B64` | die lange Zeile |
| `KONSOLE_KEYSTORE_PASSWORT` | das Passwort von eben |
| `KONSOLE_KEY_ALIAS` | `heypi` |

Die Datei `heypi-konsole.p12` und das Passwort gut aufheben (etwa im Passwortmanager), nicht in einen Chat. Ohne sie passt eine spätere Fassung wieder nur nach Deinstallieren. Mit dem festen Schlüssel signiert ist die App ab 0.2.14 (Zertifikat `CN=HeyPi-Konsole`). Eine ältere Fassung auf dem Fernseher hat noch einen Wegwerf-Schlüssel: einmal `adb uninstall eu.e_ip.heypi` und die neue Fassung installieren (Schritt 5), danach passt jede weitere – auch über Downloader.

## Wenn etwas nicht geht

| Anzeige | Was tun |
|---|---|
| „HeyPi ist nicht erreichbar“ | Ist der Pi an und per Kabel im Netz? Im WLAN-Notbetrieb hat er eine andere Adresse. Die App versucht es alle 30 Sekunden neu. |
| „Auf dem Pi läuft eine HeyPi-Fassung ohne Konsole“ | `sudo heypi update` |
| `adb connect …:5555` meldet „Connection refused“ | Chromecast mit Android 14: kabellos koppeln (Schritt 3 und 4). Fire TV: „ADB-Debugging“ ist noch nicht an – einschalten (oder aus und wieder ein), dann noch einmal |
| `adb connect` meldet „failed to authenticate“ | Am Fernseher „USB-Debugging zulassen?“ bestätigen. Keine Abfrage zu sehen: `adb disconnect`, dann `adb connect …` noch einmal und dabei auf den Bildschirm schauen |
| HeyPi fehlt in der App-Liste des Fire TV | Fassung vor 0.2.12 ohne Starteintrag für Fire TV: `adb uninstall eu.e_ip.heypi`, dann die neue Fassung installieren |
| `adb pair` meldet „Failed“ | Der Bildschirm mit dem Code war schon zu, oder ein Port war vertauscht: noch einmal „Gerät mit Kopplungscode koppeln“ |
| „Kein Schlüssel …“ oder „Der Monitor-Schlüssel gilt nicht (mehr)“ | den `adb shell am start …`-Befehl aus `sudo heypi konsole` noch einmal (nach `sudo heypi neuer-schluessel monitor` immer); bis HeyPi 0.2.14 vorher `adb shell am force-stop eu.e_ip.heypi`, sonst kommt der Schlüssel in der offenen App nicht an |
| „Langes OK blendet nichts aus“ | `sudo heypi konsole ausblenden 'Name'` |
| Unten „Wetter: Kein Ort …“ | Das Netz dieses Fernsehers fehlt in den Orten: `sudo heypi wetter` zeigt sie, mit `sudo heypi wetter '…'` alle Orte neu eintragen |
| Unten „Wetter: Bright Sky …“ | Der Pi kommt gerade nicht an die Wetterdaten. Er versucht es nach 2 Minuten wieder, die Konsole fragt dann ebenso oft nach; ein Wetter von heute bleibt so lange stehen |
| `adb install` meldet „failed to stat …/heypi-konsole.apk“ | Die App kam beim Update nicht mit (beim Sprung von 0.2.13 auf 0.2.14 oder ohne Netz): `sudo heypi update 0.2.14` – mit der Versionsnummer der installierten Fassung – holt sie nach |
| Downloader meldet „App nicht installiert“ | Die App auf dem Fernseher hat einen anderen Schlüssel: einmal per adb deinstallieren und neu installieren (Neue Fassung der App) |
| Eine Taste wirkt nicht, oder der Bildschirmschoner kommt trotzdem | Am echten Chromecast und Fire TV ist das noch nicht geprüft. Bitte melden, welche Taste was tut. |

## Gut zu wissen

- Die App öffnet nur `https://hey.pi.e-ip.eu/konsole`, keine andere Adresse. Sie hält den Bildschirm wach. Im Hintergrund (Haus-Taste, Fernseher aus) fragt sie nichts ab und lädt beim Zurückkommen neu.
- Am Fire TV stehen selbst installierte Apps mit ihrem Symbol auf einer grauen Kachel (das π mit Wellen), das breite Banner zeigt nur Google TV.
- Ab 2027 prüft Android schrittweise, ob Apps von registrierten Entwicklern stammen. Installationen per `adb` sind davon ausgenommen. Ob und wann das auch für Google TV gilt, ist offen; dann ginge Downloader am Chromecast nur noch über Googles „erweiterten Ablauf“ für unbestätigte Apps. Der Fire TV ist kein Gerät mit Google-Diensten und davon nicht betroffen.
- Das Wetter kommt vom Deutschen Wetterdienst über Bright Sky (kostenlos, ohne Konto). Der Pi fragt je Ort höchstens alle 30 Minuten, die Konsole den Pi alle 10 Minuten.
- Gebaut wird die App ohne Gradle mit `tv/build.sh`, aus einer Activity mit WebView und ohne Zusatzbibliotheken. GitHub Actions hängt `heypi-konsole-<Version>.apk` samt Prüfsumme an jedes Release.
