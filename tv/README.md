# TV-App „HeyPi“ (Konsole für den Fernseher)

Eine Activity mit WebView, ohne Zusatzbibliotheken: Sie zeigt `https://hey.pi.e-ip.eu/konsole` im Vollbild und keine andere Adresse. Einrichten und Tasten: [docs/FERNSEHER.md](../docs/FERNSEHER.md).

| Datei | Inhalt |
|---|---|
| `src/eu/e_ip/heypi/KonsoleActivity.java` | WebView, Zurück als Taste `GoBack` an die Seite, Bildschirm wach, Hinweis und neuer Versuch alle 30 s, wenn der Pi nicht antwortet |
| `src/eu/e_ip/heypi/Adresse.java` | welche Adresse die App öffnen darf (reines Java, geprüft von `test/…/AdresseTest.java`) |
| `AndroidManifest.xml`, `res/` | Starteinträge für Google TV (`LEANBACK_LAUNCHER`) und Fire TV (`LAUNCHER`), Banner 320 × 180, deutsche Texte |
| `grafik/` | Banner (Google TV) und Symbol (Fire TV, ohne Kachel: Fire OS setzt es selbst auf eine graue Kachel) als SVG; `erzeugen.sh` macht daraus die PNG-Dateien in `res/` |
| `build.sh` | baut ohne Gradle: aapt2, javac, d8, zipalign, apksigner; bricht ab, wenn einer der beiden Starteinträge fehlt |

Bauen (JDK 17 oder neuer, Node, im Android-SDK `build-tools;35.0.0` und `platforms;android-35`):

```sh
ANDROID_HOME=/pfad/zum/android-sdk tv/build.sh   # → tv/build/heypi-konsole-<Version>.apk
```

Wer HeyPi unter einem anderen Namen betreibt, ändert `START` in `Adresse.java` (und `TV_APP` und `SERVER_NAME` in `deploy/heypi`).
