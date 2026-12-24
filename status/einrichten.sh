#!/bin/bash
# statusmonitor-einrichten.sh, Fassung 1.8 (24.12.2026): der Statusmonitor für den 1337-Pi
#   Statusseite bei lima-city (Ordner /status): eine Zeile in Grün, Orange oder Rot, dazu RSS; über HeyPi auch die Werte dahinter
#   Melder am Pi (Benutzerdienst statusmelder): schickt ihr alle 2 Minuten Auslastung, Internet, Dienste (mit dem Dateifach),
#   Stabilität und Sicherungen (mit BackupDrive, den Websites und den Google-Kalendern)
# Aufruf ohne sudo:
#   bash ~/Claude/statusmonitor-einrichten.sh           einrichten oder erneuern (ein zweiter Lauf schadet nicht)
#   bash ~/Claude/statusmonitor-einrichten.sh stand     was der Pi meldet und was die Seite zeigt
#   bash ~/Claude/statusmonitor-einrichten.sh zurueck   Melder beenden und wegräumen; die Seite wird danach rot
# Quelle: https://github.com/q0ochen/HeyPi, Ordner status/
# shellcheck disable=SC1111,SC2015
set -u
C="$HOME/Claude"; K="$HOME/.config/lima-upload"; E="$HOME/.config/statusmelder"
P="$HOME/.local/bin/statusmelder"; U="$HOME/.config/systemd/user/statusmelder.service"
KENNUNG="${STATUSMONITOR_KENNUNG:-SHA256:txBZFC10WIo0nnkCPRJQlpBzwQG0DnnYTAcTnWdg/70}"
WEB="${STATUSMONITOR_WEB:-https://status.pi.e-ip.eu}"; WEB="${WEB%/}/"
[ "$(id -u)" = 0 ] && { echo "Bitte ohne sudo starten."; exit 1; }

seite() { curl -s -m 20 "$@" 2>/dev/null; }
feld() { python3 -c 'import json,sys
try: print(json.load(sys.stdin).get(sys.argv[1]) or "")
except ValueError: pass' "$1"; }

case "${1:-}" in
  stand)
    echo "Dienst: $(systemctl --user is-active statusmelder 2>/dev/null)"
    [ -x "$P" ] && "$P" stand
    echo "Seite $WEB zeigt: $(seite "$WEB?json" | feld text)"
    echo "Letzte Änderungen:"; journalctl --user -u statusmelder -n 8 --no-pager -o short-iso 2>/dev/null | cut -c1-200
    exit 0;;
  zurueck)
    systemctl --user disable --now statusmelder 2>/dev/null
    A="$C/statusmonitor-alt-$(date +%Y%m%d-%H%M%S)"; mkdir -p "$A"
    [ -e "$P" ] && mv "$P" "$A/"; [ -e "$U" ] && mv "$U" "$A/"
    systemctl --user daemon-reload 2>/dev/null
    echo "Melder beendet, Programm liegt in $A. Die Seite $WEB wird in ein paar Minuten rot; weg ist sie erst, wenn die Adresse bei lima-city gelöscht wird."
    exit 0;;
  "") ;;
  *) sed -n '2,9p' "$0"; exit 1;;
esac

mkdir -p "$C"; B="$C/statusmonitor-bericht-$(date +%Y%m%d-%H%M%S).txt"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
sag() { echo "$*" | tee -a "$B"; }
gut() { sag "  ok      $*"; }
aus() { sag "  FEHLER  $*"; sag "Ergebnis: ABGEBROCHEN (ein neuer Lauf macht dort weiter)"; echo "Bericht: $B"; exit 1; }
# LogLevel=ERROR: Der Server von lima-city schickt beim Anmelden eine Meldung mit; zu sehen sein sollen nur Fehler.
S=(ssh -F "$K/ssh_config" -o LogLevel=ERROR lima)
R=(rsync "--chmod=D755,F644" --timeout=60 -e "ssh -F $K/ssh_config -o LogLevel=ERROR")

auspacken() {
  # @EINBETTEN@ Im fertigen Skript stehen hier die Dateien selbst (packen.sh).
  local hier; hier="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  cp -r "$hier/web" "$hier/pi" "$T/"
}

sag "== Statusmonitor einrichten (Skript 1.8), $(date '+%d.%m.%Y %H:%M') auf $(hostname)"
for p in python3 rsync ssh ssh-keygen curl systemctl journalctl; do command -v $p >/dev/null || aus "$p fehlt"; done
auspacken && [ -f "$T/web/kern.php" ] && [ -f "$T/web/einblicke.js" ] && [ -f "$T/web/daten/.htaccess" ] && python3 -c 'import ast,sys; ast.parse(open(sys.argv[1], encoding="utf-8").read())' "$T/pi/statusmelder" || aus "Das Skript ist beschädigt"
FASSUNG="$(sed -n "s/^const FASSUNG = '\(.*\)';/\1/p" "$T/web/kern.php")"

sag "== Statusseite hochladen"
[ -f "$K/ssh_config" ] || aus "Der Zugang zu lima-city fehlt ($K/ssh_config). Erst lima-test.sh laufen lassen"
ssh-keygen -lf "$K/known_hosts" 2>/dev/null | grep -qF "$KENNUNG" || aus "Die Kennung von lima-city passt nicht"
"${S[@]}" true 2>"$T/fehler" || aus "keine Verbindung zu lima-city: $(tail -1 "$T/fehler")"
FREMD="$("${S[@]}" 'ls -A status 2>/dev/null' | grep -vxE '\.htaccess|robots\.txt|(index|melden|kern|einblicke)\.php|einblicke\.js|index\.html?|daten' | head -3 | tr '\n' ' ')"
[ -z "$FREMD" ] || aus "Im Ordner status liegt schon etwas anderes: $FREMD"
if [ ! -s "$E/kopf" ]; then
  mkdir -p "$E" && chmod 700 "$E" && ( umask 077; echo "X-Statusmelder-Schluessel: $(head -c 32 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n')" > "$E/kopf" ) || aus "Schlüssel nicht angelegt"
fi
sed -n 's/^X-Statusmelder-Schluessel: //p' "$E/kopf" | tr -d '\n' | sha256sum | cut -c1-64 > "$T/web/daten/schluessel.txt"
"${S[@]}" 'mkdir -p status/daten' && "${R[@]}" -rt "$T/web/" lima:status/ 2>"$T/fehler" || aus "Hochladen: $(tail -1 "$T/fehler")"
# Nur die Dateiliste zählt, nicht, was der Server sonst noch sagt.
ANDERS="$("${R[@]}" -rcn --out-format=%n "$T/web/" lima:status/ 2>"$T/fehler")" || aus "Vergleich: $(tail -1 "$T/fehler")"
ANDERS="$(grep -v '/$' <<<"$ANDERS" | head -3 | tr '\n' ' ')"
[ -z "${ANDERS// }" ] || aus "Online liegt etwas anderes als hier: $ANDERS"
gut "Seite liegt im Ordner status bei lima-city, Prüfsummen stimmen"

da() { [ "$(seite "$WEB?json" | feld fassung)" = "$FASSUNG" ]; }
warten() { local bis=$((SECONDS+$1)); until "${@:2}"; do [ $SECONDS -lt $bis ] || return 1; sleep 5; done; }
H="${WEB#*://}"; H="${H%%/*}"; H="${H%%:*}"; IP="$(getent ahostsv4 "$H" | awk 'NR==1{print $1}')"
case "$IP" in
  "") aus "$H gibt es noch nicht (kein DNS-Eintrag)";;
  192.168.*) aus "$H zeigt noch auf den Pi ($IP). Der DNS-Eintrag bei lima-city fehlt oder ist noch nicht angekommen, bitte in einer Stunde noch einmal starten";;
esac
if ! warten 90 da; then
  CODE="$(curl -s -o /dev/null -m 20 -w '%{http_code}' "$WEB" 2>/dev/null)"
  case "$?" in
    35|51|60) aus "$H hat noch kein gültiges Zertifikat, bitte in einer Stunde noch einmal starten";;
    *) aus "$WEB zeigt die Statusseite nicht (Antwort $CODE, $IP)";;
  esac
fi
gut "$WEB antwortet, Fassung $FASSUNG"
for f in kern.php einblicke.php daten/stand.json daten/schluessel.txt; do
  CODE="$(curl -s -o /dev/null -m 20 -w '%{http_code}' "$WEB$f")"
  case "$CODE" in 403|404) ;; *) aus "$f ist von außen lesbar (Antwort $CODE)";; esac
done
CODE="$(curl -s -o /dev/null -m 20 -w '%{http_code}' -X POST -d '{}' "${WEB}melden.php")"
[ "$CODE" = 403 ] || aus "Ohne Schlüssel sollte melden.php mit 403 ablehnen, Antwort war $CODE"
gut "ohne Schlüssel kann niemand etwas melden, interne Dateien sind gesperrt"
# Die Werte gibt es nur mit dem Schlüssel aus HeyPi; das kleine Programm dazu muss der Browser laden dürfen.
CODE="$(curl -s -o /dev/null -m 20 -w '%{http_code} %{content_type}' "${WEB}einblicke.js")"
case "$CODE" in "200 "*javascript*) ;; *) aus "einblicke.js kommt nicht an (Antwort $CODE)";; esac
for k in "" "$(head -c 32 /dev/urandom | sha256sum | cut -c1-64)"; do
  seite -H "X-Einblicke-Schluessel: $k" "$WEB" | grep -q 'class="einblicke' && aus "Die Einblicke sind ohne den richtigen Schlüssel zu sehen"
done
gut "Einblicke nur mit dem Schlüssel aus HeyPi"

sag "== Melder am Pi"
echo "$WEB" > "$E/adresse"
mkdir -p "$(dirname "$P")" "$(dirname "$U")"
systemctl --user stop statusmelder 2>/dev/null
install -m 755 "$T/pi/statusmelder" "$P" && install -m 644 "$T/pi/statusmelder.service" "$U" || aus "Programm nicht installiert"
Z="$("$P" einmal)" || aus "erste Meldung: $Z"
gut "erste Meldung angekommen"
touch "$T/fehler"; sleep 1
systemctl --user daemon-reload && systemctl --user enable --now statusmelder 2>/dev/null
laeuft() { [ "$(systemctl --user is-active statusmelder)" = active ] && [ "${XDG_RUNTIME_DIR:-/tmp}/statusmelder/stand.json" -nt "$T/fehler" ]; }
warten 60 laeuft || aus "Der Dienst meldet nicht: $(journalctl --user -u statusmelder -n 2 --no-pager -o cat 2>/dev/null | tail -1)"
gut "Dienst läuft und startet mit dem Pi"
# Die Sicherungen liest der Melder nur (Zustandsdateien und systemd); ist eine eingerichtet, muss er sie sehen.
BD="$HOME/.config/systemd/user/backupdrive.timer"
WS="$HOME/.local/state/backupdrive/websites.json"; WO="$HOME/.local/share/backupdrive/Backup/Websites"
KS=/var/backups/kalender/stand.json; KO="$HOME/.local/share/backupdrive/Backup/Kalender"
HINWEIS=""
if [ -x /usr/local/bin/pi-abbild ] || [ -s /var/log/kontakte-sicherung.status ] || [ -e "$BD" ] || [ -e "$WS" ] || [ -d "$WO" ] || [ -e "$KS" ] || [ -d "$KO" ]; then
  SICH="$("$P" stand | sed -n 's/^  Sicherungen  //p')"
  [ -n "$SICH" ] || aus "Der Melder sieht die Sicherungen nicht"
  [ ! -e "$BD" ] || grep -q "BackupDrive" <<<"$SICH" || aus "Der Melder sieht BackupDrive nicht"
  { [ ! -e "$WS" ] && [ ! -d "$WO" ]; } || grep -q "Websites" <<<"$SICH" || aus "Der Melder sieht die Websites nicht"
  { [ ! -e "$KS" ] && [ ! -d "$KO" ]; } || grep -q "Kalender" <<<"$SICH" || aus "Der Melder sieht die Kalender nicht"
  gut "Sicherungen: $SICH"
  # Den Vermerk von kalender-sicherung dürfen root und dieser Benutzer lesen; ohne ihn fehlen Uhrzeit, Kalender und Einträge.
  [ ! -e "$KS" ] || [ -r "$KS" ] || HINWEIS="den Vermerk von kalender-sicherung darf der Melder nicht lesen, Claude Bescheid geben"
fi
# Die Platte soll schlafen dürfen. Ihren freien Platz fragt der Melder nur beim Dateisystem ab; ob sie dabei wirklich in Ruhe bleibt,
# zeigt ihr Zähler im Kernel. Spricht die Abfrage sie an, lässt der Melder sie ab sofort weg; ungeprüft auch: Sonst weckte er sie
# womöglich alle 2 Minuten, auch nachts.
PP="$("$P" platte-pruefen)"
case $? in
  0) rm -f "$E/ohne-platte"; gut "$PP";;
  1) touch "$E/ohne-platte"; HINWEIS="${HINWEIS:+$HINWEIS; }den freien Platz der Platte zeigt die Seite nicht, Claude Bescheid geben"
     sag "  FEHLER  $PP; ab jetzt fragt der Melder ihn nicht mehr";;
  3) sag "  –       Platte: $PP";;
  *) touch "$E/ohne-platte"; HINWEIS="${HINWEIS:+$HINWEIS; }den freien Platz der Platte zeigt die Seite erst nach einer Prüfung, das Skript später noch einmal starten"
     sag "  –       Platte: $PP; ungeprüft fragt der Melder den Platz nicht";;
esac
"$P" stand | tail -n +2 | tee -a "$B"
sag "Die Seite zeigt jetzt: $(seite "$WEB?json" | feld text)"
if [ -z "$HINWEIS" ]; then sag "Ergebnis: ALLES BESTANDEN"; else sag "Ergebnis: BESTANDEN, ABER $HINWEIS"; fi
echo "Seite: $WEB   Feed: $WEB?feed"; echo "Bericht: $B"
