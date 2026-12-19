# HeyPi auf dem Fernseher (Chromecast mit Google TV)

Die **Konsole** (`/konsole`) zeigt den Kalender als Text, wie die Text-Ansicht am Pi (`heypi-monitor text`), nur größer und für die Fernbedienung gemacht. Die kleine App **HeyPi** zeigt am Chromecast nur diese Seite im Vollbild. Der Pi schickt nur die Daten, gestreamt wird nichts. Das WLAN am Pi braucht es nicht: Der Pi hängt per Kabel an der Fritzbox, der Chromecast in ihrem WLAN – beide sind im selben Heimnetz.

## Tasten

| Taste | Wirkung |
|---|---|
| ← / → | eine Woche zurück oder vor |
| ↑ / ↓ | drei Zeilen hoch oder runter |
| OK kurz | Kalender neu laden (der Pi holt höchstens alle 30 Sekunden neu von Google) |
| OK lang (ab 0,6 Sekunden) | den Kalender aus `sudo heypi konsole ausblenden` aus- oder wieder einblenden |
| Zurück | zwischen Woche und Liste wechseln, dabei zu heute |
| Haus | die App verlassen |

Nach 10 Minuten ohne Taste springt die Konsole zurück zu heute. Unten links steht, was läuft (oder kurz eine Meldung), unten rechts „Stand 14:27“: So alt ist der Kalender. Ein ausgeblendeter Kalender steht blass ganz vorn in der Legende („□ ohne Work & Family“). Das merkt sich der Fernseher auch über einen Neustart hinweg. Ein Termin, der auch in einem sichtbaren Kalender steht, bleibt sichtbar.

Am Rechner geht die Konsole auch im Browser: `https://hey.pi.e-ip.eu/konsole#token=…` (Link aus `sudo heypi konsole`), Esc oder die Rücktaste statt Zurück, Enter statt OK.

## Einmal einrichten

### 1. Auf dem Pi

HeyPi muss mindestens Fassung 0.2.10 haben (`sudo heypi update`). Dann:

```sh
sudo heypi konsole ausblenden 'Work & Family'
sudo heypi konsole
```

Die erste Zeile legt fest, welchen Kalender langes OK schaltet. Mehrere Kalender trennt ein Semikolon. Die Namen schreibst du wie in Google Kalender. Der Befehl zeigt danach, welcher Name zu welchem Kalender passt. Die zweite Zeile zeigt den Link mit dem Monitor-Schlüssel und den fertigen `adb`-Befehl für Schritt 4. Den Schlüssel nicht weitergeben.

### 2. adb auf dem Laptop

- **Windows:** „SDK Platform-Tools“ von https://developer.android.com/tools/releases/platform-tools laden und entpacken. Im entpackten Ordner eine PowerShell öffnen, dann `.\adb.exe` statt `adb` schreiben.
- **Linux:** `sudo apt install adb`

### 3. Am Chromecast: USB-Debugging einschalten

1. Einstellungen → System → Info → siebenmal auf „Android TV OS-Build“ drücken, bis „Du bist jetzt Entwickler“ erscheint.
2. Einstellungen → System → Entwickleroptionen → „USB-Debugging“ einschalten.
3. Die IP-Adresse des Chromecast nachsehen: Einstellungen → Netzwerk und Internet → das WLAN → IP-Adresse.

Die Wege können je nach Android-Fassung leicht anders heißen.

### 4. Installieren

```sh
adb connect 192.168.137.XX:5555
```

Am Fernseher fragt der Chromecast „USB-Debugging zulassen?“. Wähle „Immer von diesem Computer zulassen“, dann OK. Danach:

```sh
adb install heypi-konsole-0.2.10.apk
adb shell am start -n eu.e_ip.heypi/.KonsoleActivity -d 'https://hey.pi.e-ip.eu/konsole#token=…'
```

Die APK liegt am Release auf GitHub. Die zweite Zeile kopierst du fertig aus `sudo heypi konsole`. Sie übergibt der App einmal den Schlüssel, danach merkt ihn sich die Seite. Jetzt erscheint die Woche.

### 5. Aufräumen

- Entwickleroptionen → „USB-Debugging“ wieder ausschalten. Am Laptop `adb disconnect`.
- Die App heißt **HeyPi** und steht unter den Apps von Google TV.

## Neue Fassung der App

Meist ist keine nötig: Die Seite kommt vom Pi und wird mit jedem HeyPi-Update neu. Nur wenn die Versionshinweise eine neue TV-App nennen:

- **Ohne festen Signaturschlüssel** (so baut GitHub die App, solange keiner hinterlegt ist): erst `adb uninstall eu.e_ip.heypi`, dann Schritt 4 ganz. Der Fernseher vergisst dabei den Schlüssel und den ausgeblendeten Kalender.
- **Mit festem Signaturschlüssel:** `adb install -r heypi-konsole-<Version>.apk` – alles bleibt.

## Fester Signaturschlüssel (freiwillig)

Damit eine neue Fassung über die alte passt, signiert GitHub die App mit einem Schlüssel, der in den Secrets des Repos liegt. Ins Repo gehört er nicht. Einmal in der Linux-VM des Laptops (`keytool` kommt mit `sudo apt install openjdk-17-jre-headless`):

```sh
keytool -genkeypair -keystore heypi-konsole.p12 -storetype PKCS12 -alias heypi -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=HeyPi-Konsole"
base64 -w0 heypi-konsole.p12 > heypi-konsole.p12.txt
```

Unter Windows statt der zweiten Zeile in PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\heypi-konsole.p12")) > heypi-konsole.p12.txt`.

Auf GitHub: Repo → Settings → Secrets and variables → Actions → New repository secret:

| Secret | Inhalt |
|---|---|
| `KONSOLE_KEYSTORE_B64` | der Inhalt von `heypi-konsole.p12.txt` |
| `KONSOLE_KEYSTORE_PASSWORT` | das Passwort, das `keytool` erfragt hat |
| `KONSOLE_KEY_ALIAS` | `heypi` |

Die Datei `heypi-konsole.p12` gut aufheben, sonst geht es später nur wieder mit Deinstallieren. Die App, die schon auf dem Fernseher liegt, hat noch den alten Schlüssel: einmal `adb uninstall eu.e_ip.heypi`, danach passt jede neue Fassung.

## Wenn etwas nicht geht

| Anzeige | Was tun |
|---|---|
| „HeyPi ist nicht erreichbar“ | Ist der Pi an und per Kabel im Netz? Im WLAN-Notbetrieb hat er eine andere Adresse. Die App versucht es alle 30 Sekunden neu. |
| „Auf dem Pi läuft eine HeyPi-Fassung ohne Konsole“ | `sudo heypi update` |
| „Kein Schlüssel …“ oder „Der Monitor-Schlüssel gilt nicht (mehr)“ | den `adb shell am start …`-Befehl aus `sudo heypi konsole` noch einmal (nach `sudo heypi neuer-schluessel monitor` immer) |
| „Langes OK blendet nichts aus“ | `sudo heypi konsole ausblenden 'Name'` |
| Eine Taste wirkt nicht, oder der Bildschirmschoner kommt trotzdem | Am echten Chromecast ist das noch nicht geprüft. Bitte melden, welche Taste was tut. |

## Gut zu wissen

- Die App öffnet nur `https://hey.pi.e-ip.eu/konsole`, keine andere Adresse. Sie hält den Bildschirm wach. Im Hintergrund (Haus-Taste, Fernseher aus) fragt sie nichts ab und lädt beim Zurückkommen neu.
- Ab Januar 2027 prüft Android schrittweise, ob Apps von registrierten Entwicklern stammen. Installationen per `adb` sind davon ausgenommen.
- Gebaut wird die App ohne Gradle mit `tv/build.sh`, aus einer Activity mit WebView und ohne Zusatzbibliotheken. GitHub Actions hängt `heypi-konsole-<Version>.apk` samt Prüfsumme an jedes Release.
