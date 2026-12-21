# Siri-Kurzbefehl für HeyPi

Mit diesem Kurzbefehl sagst du „Hey Siri, Pi“, dann deinen Wunsch („Spiel Musik von Norah Jones“) – Siri schreibt mit, schickt den Text an den Pi und liest die Antwort vor. Das klappt im Heimnetz in Sonneberg und Bamberg und unterwegs mit VPN.

## Vorher

- HeyPi läuft auf dem Pi, und `https://hey.pi.e-ip.eu` ist im Browser erreichbar.
- Die Web-App ist auf dem iPhone eingerichtet. Unten auf **Schlüssel** und dann **Schlüssel für Siri kopieren** tippen: Dann liegt die fertige Header-Zeile (`Bearer …`) in der Zwischenablage, und du fügst sie in Schritt 4 nur noch ein. Ohne Web-App zeigt `sudo heypi schluessel` dieselbe Zeile.

## Einrichten

1. App **Kurzbefehle** öffnen → **+**.
2. Oben auf den Namen tippen → **Umbenennen** → `Pi`. Der Name ist das, was du zu Siri sagst.
3. Aktion **Text diktieren** hinzufügen.
   - **Sprache:** Deutsch (Deutschland)
   - **Zuhören beenden:** Nach Pause
4. Aktion **Inhalte von URL abrufen** hinzufügen.
   - **URL:** `https://hey.pi.e-ip.eu/api/befehl`
   - Auf den Pfeil tippen und aufklappen:
   - **Methode:** POST
   - **Header:** neuer Header, Schlüssel `Authorization`, Wert: die kopierte Zeile einfügen (`Bearer`, ein Leerzeichen, dann der Zugangsschlüssel)
   - **Anfragetext:** JSON → neues Feld vom Typ **Text**, Schlüssel `text`, Wert: Variable **Diktierter Text**
5. Aktion **Wörterbuchwert abrufen** hinzufügen: **Wert** für Schlüssel `antwort` in **Inhalte der URL**.
6. Aktion **Text sprechen** hinzufügen: Text = **Wörterbuchwert**.
7. Fertig. Test: „Hey Siri, Pi“ → „Spiel Radio Bayern 3“.

So sieht der Ablauf aus:

```
Text diktieren (Deutsch)
Inhalte von https://hey.pi.e-ip.eu/api/befehl abrufen
    Methode: POST · Header: Authorization = Bearer <Schlüssel> · JSON: text = Diktierter Text
Wert für „antwort“ in Inhalte der URL abrufen
Wörterbuchwert sprechen
```

## Wenn es nicht klappt

| Siri sagt … | Ursache |
|---|---|
| „Der Zugangsschlüssel für HeyPi fehlt oder stimmt nicht.“ | Header prüfen: `Bearer`, ein Leerzeichen, dann der Schlüssel ohne Anführungszeichen |
| nichts, oder der Kurzbefehl meldet einen Fehler beim Abrufen | iPhone nicht im Heimnetz oder VPN aus; oder die Fritzbox blockt den Namen (DNS-Rebind-Ausnahme für `hey.pi.e-ip.eu` fehlt) |
| „Music Assistant antwortet gerade nicht.“ | Music Assistant läuft nicht (auf dem Pi: `heypi status`) |
| „Music Assistant lässt mich nicht rein …“ | Schlüssel abgelaufen (gilt ein Jahr): `sudo heypi ma-schluessel` |
| „Ich finde den Lautsprecher 1337-Pi nicht …“ | squeezelite läuft nicht oder heißt in Music Assistant anders (`heypi status`) |
| „Dazu habe ich nichts gefunden …“ | Apple-Music-Anmeldung in Music Assistant abgelaufen (alle 180 Tage) oder der Name wurde falsch verstanden |

## Kurz und schnell

Für Dinge ohne Diktat lohnt sich je ein eigener Kurzbefehl mit festem Text, zum Beispiel **„Pi Pause“** oder **„Pi leiser“**: wie oben, aber statt „Text diktieren“ steht im JSON-Feld `text` direkt `Pause` bzw. `leiser`.

Genauso für den Countdown: Kurzbefehl **„Pi Countdown“** mit festem Text `Wie lange noch` – dann reicht „Hey Siri, Pi Countdown“, und Siri sagt etwa „Noch 335 Stunden, also 13 Tage, 23 Stunden und 48 Minuten – bis Montag, 4. Januar, 12:00 Uhr.“ Mit dem Kurzbefehl „Pi“ und Diktat geht es auch: „Hey Siri, Pi“ → „Wie lange noch?“
