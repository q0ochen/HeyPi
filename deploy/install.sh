#!/usr/bin/env bash
# HeyPi auf dem Raspberry Pi einrichten, prüfen oder entfernen (Raspberry Pi OS 13 „Trixie“).
#
#   sudo bash install.sh                   einrichten oder auf diese Fassung bringen (wiederholbar)
#   sudo bash install.sh pruefen           nur nachsehen, nichts ändern
#   sudo bash install.sh zurueck           HeyPi entfernen; Einstellungen und Music-Assistant-Daten bleiben
#   sudo bash install.sh zurueck --alles   zusätzlich Einstellungen, Countdown, Music-Assistant-Daten und -Abbild löschen
#                                          (und was der letzte Neustart des Powerline-Adapters ergab)
#
# Was eingerichtet wird:
#   - Pakete aus Debian: nodejs, podman, squeezelite, pipewire-alsa, curl
#   - HeyPi nach /opt/heypi (Dienst heypi, eigener Systembenutzer heypi), Einstellungen in /etc/heypi/heypi.env
#   - Music Assistant als Podman-Container (Dienst music-assistant, Daten in /var/lib/heypi/music-assistant)
#   - squeezelite als Benutzerdienst des Desktop-Benutzers (spielt über PipeWire), der Systemdienst wird maskiert
#   - Helfer heypi-lautstaerke (läuft als Desktop-Benutzer): HeyPi regelt die Lautstärke des ganzen Pi
#   - nginx-Seite für https://hey.pi.e-ip.eu mit dem vorhandenen Zertifikat
#   - Knöpfe „Nur Powerline“ und „Powerline und Pi“ (ohne Adapter „Pi neu starten“): je eine Pfad-Einheit und ein kleiner
#     Dienst als root, HeyPi legt nur einen Vermerk an. Die Adresse des Powerline-Adapters am Kabel sucht die Einrichtung
#     selbst (nur in heypi.env)
#   - Befehl `heypi` (status, schluessel, ma-schluessel, update …)
#
# Protokoll: /var/log/heypi/einrichtung.log
# Deutsche Anführungszeichen („…“) stehen absichtlich in Texten; „A && ok || warn“ ist hier gewollt.
# shellcheck disable=SC1111,SC2015
set -Eeuo pipefail
shopt -s nullglob
umask 022
export LC_ALL=C.UTF-8

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RELEASE_DIR="$(cd "$HERE/.." && pwd)"
VERSION="$(tr -d '[:space:]' < "$RELEASE_DIR/VERSION" 2>/dev/null || true)"
MODE="${1:-installieren}"
ALLES="${2:-}"

# Anpassbar über die Umgebung (für Tests oder einen anderen Pi).
SERVER_NAME="${HEYPI_SERVER_NAME:-hey.pi.e-ip.eu}"
CERT_DIR="${HEYPI_CERT_DIR:-/etc/acme-certs/pi.e-ip.eu}"
STATE_FILE=/var/lib/heypi/einrichtung.state
# Wer den Ton bekommt: angegeben, beim letzten Lauf gemerkt, wer sudo aufgerufen hat, sonst q0ochen.
REMEMBERED_USER="$(sed -n 's/^desktop_user=//p' "$STATE_FILE" 2>/dev/null | tail -n 1 || true)"
DESKTOP_USER="${HEYPI_DESKTOP_USER:-${REMEMBERED_USER:-${SUDO_USER:-q0ochen}}}"
PLAYER_NAME="${HEYPI_PLAYER:-1337-Pi}"
MA_IMAGE_REPO="ghcr.io/music-assistant/server"
MA_IMAGE="${HEYPI_MA_IMAGE:-$MA_IMAGE_REPO:2.10.15}"
MIN_FREE_GB=6

INSTALL_ROOT=/opt/heypi
ENV_DIR=/etc/heypi
ENV_FILE=$ENV_DIR/heypi.env
STATE_DIR=/var/lib/heypi
MA_DATA=$STATE_DIR/music-assistant
# Zustand von HeyPi selbst (Countdown); legt systemd an (StateDirectory= in heypi.service).
HEYPI_DATA=$STATE_DIR/zustand
QUADLET=/etc/containers/systemd/music-assistant.container
UNIT=/etc/systemd/system/heypi.service
USER_UNIT=/etc/systemd/user/heypi-squeezelite.service
VOLUME_UNIT=/etc/systemd/system/heypi-lautstaerke.service
VOLUME_SOCKET=/run/heypi-lautstaerke/socket
REBOOT_PATH=/etc/systemd/system/heypi-neustart.path
REBOOT_SERVICE=/etc/systemd/system/heypi-neustart.service
REBOOT_FILE=/run/heypi/neustart
POWERLINE_PATH=/etc/systemd/system/heypi-powerline.path
POWERLINE_SERVICE=/etc/systemd/system/heypi-powerline.service
POWERLINE_FILE=/run/heypi/powerline
# Was der letzte Neustart des Adapters ergab; legt systemd an (StateDirectory= in heypi-powerline.service).
POWERLINE_DATA=/var/lib/heypi-powerline
POWERLINE_PROGRAM=$INSTALL_ROOT/current/deploy/heypi-powerline
NGINX_SITE=/etc/nginx/sites-available/$SERVER_NAME
NGINX_LINK=/etc/nginx/sites-enabled/$SERVER_NAME
ADMIN_CMD=/usr/local/sbin/heypi
MONITOR_CMD=/usr/local/bin/heypi-monitor
LOG_DIR=/var/log/heypi
MA_URL=http://127.0.0.1:8095

PROBLEMS=0
WARNINGS=0

ok()   { printf '  ✓ %s\n' "$*"; }
info() { printf '  · %s\n' "$*"; }
warn() { printf '  ! %s\n' "$*"; WARNINGS=$((WARNINGS + 1)); }
bad()  { printf '  ✗ %s\n' "$*"; PROBLEMS=$((PROBLEMS + 1)); }
step() { printf '\n== %s\n' "$*"; }
fail() { printf '\n✗ %s\n' "$*" >&2; exit 1; }

on_error() {
  local code=$? line=$1 command=$2
  printf '\n✗ Abgebrochen (Zeile %s, Code %s): %s\n' "$line" "$code" "$command" >&2
  printf '  Protokoll: %s/einrichtung.log – ein zweiter Lauf setzt dort fort, wo es gehakt hat.\n' "$LOG_DIR" >&2
  exit "$code"
}
trap 'on_error "$LINENO" "$BASH_COMMAND"' ERR

usage() {
  sed -n '2,8p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

require_root() {
  [[ $EUID -eq 0 ]] || fail "Bitte mit sudo starten: sudo bash $0 $MODE"
}

start_log() {
  install -d -m 0750 "$LOG_DIR"
  exec > >(tee -a "$LOG_DIR/einrichtung.log") 2>&1
  printf '\n===== %s · HeyPi %s · %s =====\n' "$(date '+%F %T')" "${VERSION:-?}" "$MODE"
}

state_get() { [[ -f $STATE_FILE ]] && sed -n "s/^$1=//p" "$STATE_FILE" | tail -n 1 || true; }
state_set() {
  install -d -m 0755 "$STATE_DIR"
  touch "$STATE_FILE"
  local rest
  rest="$(grep -v "^$1=" "$STATE_FILE" || true)"
  printf '%s\n%s=%s\n' "$rest" "$1" "$2" | sed '/^$/d' > "$STATE_FILE.neu"
  mv -f "$STATE_FILE.neu" "$STATE_FILE"
}

env_get() { [[ -f $ENV_FILE ]] && sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1 || true; }

wait_for_url() {
  local url=$1 seconds=$2
  for ((i = 0; i < seconds; i++)); do
    curl -fsS -o /dev/null --max-time 3 "$url" 2>/dev/null && return 0
    sleep 1
  done
  return 1
}

is_installed() { dpkg-query -W -f='${Status}' "$1" 2>/dev/null | grep -q 'install ok installed'; }

# Name des Programms, das auf dem Port lauscht (aus „users:(("node",pid=…“ wird „node“).
port_owner() {
  ss -Hltnp "sport = :$1" 2>/dev/null | grep -oE 'users:\(\("[^"]+"' | head -n 1 | sed -e 's/^users:(("//' -e 's/"$//' || true
}

desktop_uid() { id -u "$DESKTOP_USER"; }

user_systemctl() { systemctl --user -M "$DESKTOP_USER@" "$@"; }

# ---------------------------------------------------------------------------------------------------------------
# Prüfen

check_release() {
  [[ $VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { bad "Keine gültige Version in $RELEASE_DIR/VERSION"; return; }
  if [[ -f $RELEASE_DIR/server/heypi-server.mjs && -f $RELEASE_DIR/web/index.html && -f $HERE/heypi ]]; then
    ok "Release HeyPi $VERSION vollständig ($RELEASE_DIR)"
  else
    bad "Release unvollständig: $RELEASE_DIR"
  fi
}

check_system() {
  local codename="" pretty=""
  if [[ -r /etc/os-release ]]; then
    # shellcheck source=/dev/null
    codename="$(. /etc/os-release && echo "${VERSION_CODENAME:-}")"
    # shellcheck source=/dev/null
    pretty="$(. /etc/os-release && echo "${PRETTY_NAME:-}")"
  fi
  [[ $codename == trixie ]] && ok "System: $pretty" || warn "Gebaut für Debian 13 (trixie), gefunden: ${pretty:-unbekannt}"
  [[ $(uname -m) == aarch64 ]] && ok "64 Bit (aarch64)" || warn "Gebaut für aarch64, gefunden: $(uname -m)"
  if id "$DESKTOP_USER" > /dev/null 2>&1; then
    ok "Desktop-Benutzer für den Ton: $DESKTOP_USER"
  else
    bad "Benutzer $DESKTOP_USER fehlt (anderen mit HEYPI_DESKTOP_USER=… angeben)"
  fi
  [[ $PLAYER_NAME =~ ^[A-Za-z0-9._\ -]+$ ]] || bad "Ungeeigneter Lautsprecher-Name: $PLAYER_NAME"
}

find_certs() {
  CERT_FILE="" KEY_FILE=""
  # Dieselben Dateien wie die vorhandene Seite für pi.e-ip.eu (die Namen legt die Zertifikats-Einrichtung fest).
  local files=(/etc/nginx/sites-enabled/* /etc/nginx/conf.d/*.conf)
  if ((${#files[@]})); then
    CERT_FILE="$(grep -hoE '^\s*ssl_certificate\s+[^;]+' "${files[@]}" 2>/dev/null | awk '{print $2}' | grep -F "$CERT_DIR/" | head -n 1 || true)"
    KEY_FILE="$(grep -hoE '^\s*ssl_certificate_key\s+[^;]+' "${files[@]}" 2>/dev/null | awk '{print $2}' | grep -F "$CERT_DIR/" | head -n 1 || true)"
  fi
  local name
  if [[ -z $CERT_FILE ]]; then
    for name in fullchain.pem fullchain.cer fullchain.crt cert.pem; do [[ -f $CERT_DIR/$name ]] && { CERT_FILE=$CERT_DIR/$name; break; }; done
  fi
  if [[ -z $KEY_FILE ]]; then
    for name in privkey.pem key.pem "$(basename "$CERT_DIR").key"; do [[ -f $CERT_DIR/$name ]] && { KEY_FILE=$CERT_DIR/$name; break; }; done
  fi
  [[ -n $CERT_FILE && -f $CERT_FILE && -n $KEY_FILE && -f $KEY_FILE ]]
}

check_nginx() {
  if ! command -v nginx > /dev/null; then
    bad "nginx fehlt (es trägt sonst die Kontakte – ist es noch installiert?)"
    return
  fi
  ok "nginx vorhanden"
  if find_certs; then
    ok "Zertifikat: $CERT_FILE"
    if command -v openssl > /dev/null; then
      if openssl x509 -in "$CERT_FILE" -noout -checkhost "$SERVER_NAME" 2>/dev/null | grep -q 'does match'; then
        ok "Zertifikat gilt für $SERVER_NAME"
      else
        bad "Zertifikat gilt nicht für $SERVER_NAME"
      fi
      openssl x509 -in "$CERT_FILE" -noout -checkend 604800 > /dev/null 2>&1 || warn "Zertifikat läuft in weniger als 7 Tagen ab"
    fi
  else
    bad "Kein Zertifikat in $CERT_DIR gefunden (HEYPI_CERT_DIR=… angeben)"
  fi
}

check_packages() {
  local missing=() package
  for package in nodejs podman squeezelite curl ca-certificates; do is_installed "$package" || missing+=("$package"); done
  if is_installed pipewire && ! is_installed pipewire-alsa; then missing+=(pipewire-alsa); fi
  if is_installed pipewire && ! is_installed wireplumber; then missing+=(wireplumber); fi
  if ((${#missing[@]})); then info "Wird installiert: ${missing[*]}"; else ok "Pakete vollständig"; fi
}

check_ports() {
  local port owner
  for port in 8930 8095 8097 3483 9000; do
    owner="$(port_owner "$port")"
    case "$port:$owner" in
      *:) ;;
      8930:node) ;;
      8095:* | 8097:* | 3483:* | 9000:*) [[ $owner =~ ^(python|python3|mass|conmon|podman|pasta|rootlessport)$ ]] || warn "Port $port ist belegt von „$owner“ (braucht Music Assistant)" ;;
      *) warn "Port $port ist belegt von „$owner“" ;;
    esac
  done
  ok "Ports geprüft (8930 HeyPi; 8095, 8097, 3483, 9000 Music Assistant)"
}

check_disk() {
  if command -v podman > /dev/null && podman image exists "$MA_IMAGE" 2> /dev/null; then
    ok "Music-Assistant-Abbild schon da ($MA_IMAGE)"
    return
  fi
  local free_gb
  free_gb="$(df -BG --output=avail /var/lib 2>/dev/null | tail -n 1 | tr -dc '0-9' || true)"
  if [[ -n $free_gb && $free_gb -ge $MIN_FREE_GB ]]; then
    ok "Freier Speicher: ${free_gb} GB (Music Assistant braucht rund 3 GB)"
  else
    bad "Zu wenig freier Speicher: ${free_gb:-?} GB, nötig sind mindestens $MIN_FREE_GB GB"
  fi
}

check_network() {
  local code
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 https://ghcr.io/v2/ || true)"
  if [[ $code == 401 || $code == 200 ]]; then ok "GitHub-Container-Registry erreichbar"; else warn "ghcr.io nicht erreichbar (Antwort ${code:-keine}) – nötig für Music Assistant"; fi
}

check_existing() {
  if [[ -L $INSTALL_ROOT/current ]]; then
    info "Eingerichtet ist HeyPi $(cat "$INSTALL_ROOT/current/VERSION" 2>/dev/null || echo '?') – wird auf $VERSION gebracht"
  fi
  if systemctl is-enabled --quiet squeezelite.service 2>/dev/null; then
    info "Der Systemdienst squeezelite ist an – HeyPi schaltet ihn ab (er kommt nicht an PipeWire)"
  fi
}

check_all() {
  step "HeyPi $VERSION – Prüfung (ändert nichts)"
  check_release
  check_system
  check_nginx
  check_packages
  check_ports
  check_disk
  check_network
  check_existing
  printf '\n'
  if ((PROBLEMS)); then
    printf '✗ %s Problem(e), %s Hinweis(e). Erst beheben, dann einrichten.\n' "$PROBLEMS" "$WARNINGS"
    exit 1
  fi
  printf '✓ Bereit zum Einrichten (%s Hinweis(e)): sudo bash %s\n' "$WARNINGS" "$0"
}

# ---------------------------------------------------------------------------------------------------------------
# Einrichten

install_packages() {
  local missing=() package
  for package in nodejs podman squeezelite curl ca-certificates; do is_installed "$package" || missing+=("$package"); done
  if is_installed pipewire && ! is_installed pipewire-alsa; then missing+=(pipewire-alsa); fi
  if is_installed pipewire && ! is_installed wireplumber; then missing+=(wireplumber); fi
  if ((${#missing[@]} == 0)); then
    ok "Pakete vollständig"
  else
    info "Installiere: ${missing[*]}"
    apt-get update
    DEBIAN_FRONTEND=noninteractive apt-get install -y "${missing[@]}"
    state_set pakete "$(state_get pakete) ${missing[*]}"
    ok "Pakete installiert"
  fi
  node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 20 || (a === 20 && b >= 19) ? 0 : 1)' ||
    fail "Node $(node --version) ist zu alt, nötig ist 20.19 oder neuer"
  ok "Node $(node --version)"
}

ensure_user() {
  if id heypi > /dev/null 2>&1; then
    ok "Systembenutzer heypi vorhanden"
  else
    useradd --system --home-dir /nonexistent --no-create-home --shell /usr/sbin/nologin --comment "HeyPi" heypi
    ok "Systembenutzer heypi angelegt"
  fi
}

# Lädt die TV-App zu dieser Fassung vom Release und prüft die Prüfsumme. Klappt das nicht (offline, Release ohne App),
# läuft die Einrichtung trotzdem weiter.
tv_app_download() {
  local dest=$1 apk="heypi-konsole-$VERSION.apk" base="https://github.com/q0ochen/HeyPi/releases/download/v$VERSION" dir
  dir="$(mktemp -d)"
  if curl -fsSL --proto '=https' --max-time 120 -o "$dir/$apk" "$base/$apk" 2> /dev/null &&
    curl -fsSL --proto '=https' --max-time 60 -o "$dir/$apk.sha256" "$base/$apk.sha256" 2> /dev/null &&
    (cd "$dir" && sha256sum -c --quiet "$apk.sha256" > /dev/null 2>&1); then
    install -D -m 0644 -o root -g root "$dir/$apk" "$dest"
    ok "TV-App $VERSION geladen – zum Nachinstallieren unter https://$SERVER_NAME/heypi.apk"
  else
    info "TV-App $VERSION nicht geladen (offline, fehlt im Release oder Prüfsumme falsch) – später: sudo heypi update $VERSION"
  fi
  rm -rf -- "$dir"
  return 0
}

install_release() {
  local target=$INSTALL_ROOT/releases/$VERSION
  PREVIOUS_RELEASE="$(readlink "$INSTALL_ROOT/current" 2>/dev/null || true)"
  install -d -m 0755 "$INSTALL_ROOT/releases"
  if [[ $RELEASE_DIR != "$target" ]]; then
    rm -rf "$target.neu"
    install -d -m 0755 "$target.neu"
    local item
    for item in server web deploy VERSION LICENSE README.md THIRD-PARTY-LICENSES.txt; do
      [[ -e $RELEASE_DIR/$item ]] && cp -a "$RELEASE_DIR/$item" "$target.neu/"
    done
    # Die TV-App gehört nicht ins Archiv; „heypi update“ von 0.2.14 legt sie daneben.
    if [[ -f $RELEASE_DIR/tv/heypi-konsole.apk ]]; then
      install -D -m 0644 "$RELEASE_DIR/tv/heypi-konsole.apk" "$target.neu/tv/heypi-konsole.apk"
    fi
    chown -R root:root "$target.neu"
    chmod -R u+rwX,go+rX,go-w "$target.neu"
    chmod 0755 "$target.neu/deploy/heypi" "$target.neu/deploy/install.sh" "$target.neu/deploy/heypi-powerline"
    rm -rf "$target"
    mv "$target.neu" "$target"
  fi
  # Sonst holt sie dieses Skript selbst: Es kommt immer aus der neuen Fassung, „heypi update“ dagegen aus der alten (beim
  # Sprung 0.2.13 → 0.2.14 kam die App darum nicht mit). HeyPi bietet sie unter /heypi.apk zum Nachinstallieren an.
  [[ -f $target/tv/heypi-konsole.apk ]] || tv_app_download "$target/tv/heypi-konsole.apk"
  ln -sfn "releases/$VERSION" "$INSTALL_ROOT/current.neu"
  mv -Tf "$INSTALL_ROOT/current.neu" "$INSTALL_ROOT/current"
  ok "Programm: $INSTALL_ROOT/current → releases/$VERSION"
  # Die drei neuesten Fassungen behalten.
  local versions=() dir old
  for dir in "$INSTALL_ROOT"/releases/*/; do
    dir="${dir%/}"
    dir="${dir##*/}"
    [[ $dir =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] && versions+=("$dir")
  done
  ((${#versions[@]} > 3)) || return 0
  while read -r old; do
    if [[ -n $old && $old != "$VERSION" ]]; then
      rm -rf "${INSTALL_ROOT:?}/releases/$old"
      info "Alte Fassung $old entfernt"
    fi
  done < <(printf '%s\n' "${versions[@]}" | sort -V | head -n -3)
  return 0
}

new_token() { head -c 24 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n'; }

ensure_env() {
  install -d -m 0750 -o root -g heypi "$ENV_DIR"
  if [[ -f $ENV_FILE ]]; then
    ok "Einstellungen vorhanden: $ENV_FILE"
  else
    cat > "$ENV_FILE.neu" << EOF
# HeyPi – Einstellungen. Nach Änderungen: sudo systemctl restart heypi
# Zugangsschlüssel für Web-App und Siri-Kurzbefehl (anzeigen: sudo heypi schluessel)
HEYPI_TOKEN=$(new_token)
# Eigener Schlüssel für den Monitor (getrennt widerrufbar)
HEYPI_MONITOR_TOKEN=$(new_token)
HEYPI_PORT=8930
# Lautstärke des ganzen Pi über den Helfer heypi-lautstaerke (leer: Lautstärke in Music Assistant)
HEYPI_LAUTSTAERKE_SOCKET=$VOLUME_SOCKET
HEYPI_LOG_LEVEL=info
# Music Assistant; MA_TOKEN trägt „sudo heypi ma-schluessel“ ein
MA_URL=$MA_URL
MA_TOKEN=
MA_PLAYER=$PLAYER_NAME
# Kalender für den Monitor – geheim, eintragen mit „sudo heypi kalender“
HEYPI_KALENDER_ICS=
EOF
    mv "$ENV_FILE.neu" "$ENV_FILE"
    ok "Einstellungen angelegt, neuer Zugangsschlüssel: $ENV_FILE"
  fi
  # Seit 0.2.0: eigener Schlüssel für den Monitor und die Lautstärke des Pi über den Helfer.
  if [[ -z $(env_get HEYPI_MONITOR_TOKEN) ]]; then
    printf '# Eigener Schlüssel für den Monitor (getrennt widerrufbar)\nHEYPI_MONITOR_TOKEN=%s\n' "$(new_token)" >> "$ENV_FILE"
    ok "Monitor-Schlüssel angelegt"
  fi
  if ! grep -q '^HEYPI_LAUTSTAERKE_SOCKET=' "$ENV_FILE"; then
    printf '# Lautstärke des ganzen Pi über den Helfer heypi-lautstaerke (leer: Lautstärke in Music Assistant)\nHEYPI_LAUTSTAERKE_SOCKET=%s\n' "$VOLUME_SOCKET" >> "$ENV_FILE"
    ok "Lautstärke läuft über den Pi"
  fi
  # Seit 0.2.11: Statuszeile in der Web-App. Zu hey.pi.e-ip.eu gehört status.pi.e-ip.eu; gibt es die Seite (noch) nicht, sieht
  # das nächste Update wieder nach. Eine leere Einstellung („sudo heypi statusseite aus“) bleibt leer.
  if ! grep -q '^HEYPI_STATUSSEITE=' "$ENV_FILE" && [[ $SERVER_NAME == hey.?* ]]; then
    local status_page="https://status.${SERVER_NAME#hey.}/"
    if curl -fsS --max-time 10 "$status_page?json" 2> /dev/null | grep -q '"stufe"'; then
      printf '# Statusseite des Pi: ihre Zeile steht in der Web-App (leer: keine Statuszeile)\nHEYPI_STATUSSEITE=%s\n' "$status_page" >> "$ENV_FILE"
      ok "Statuszeile in der Web-App: $status_page"
    else
      info "Keine Statusseite unter $status_page – später eintragen: sudo heypi statusseite $status_page"
    fi
  fi
  # Seit 0.2.20: Knöpfe „Nur Powerline“ und „Powerline und Pi“ unter „Neustart“. Die Adresse des Adapters am Kabel steht nur
  # hier (das Repo ist öffentlich).
  # Antwortet keiner (keine Powerline am Kabel, der Adapter hängt gerade, der Pi ist im WLAN), sieht das nächste Update wieder
  # nach. Eine leere Einstellung („sudo heypi powerline aus“) bleibt leer.
  if ! grep -q '^HEYPI_POWERLINE=' "$ENV_FILE"; then
    local adapter
    if adapter="$("$POWERLINE_PROGRAM" suchen 2> /dev/null)" && [[ -n $adapter ]]; then
      printf '# Powerline-Adapter am Kabel des Pi für „Nur Powerline“ und „Powerline und Pi“ (sudo heypi powerline suchen|aus)\nHEYPI_POWERLINE=%s\n' "$adapter" >> "$ENV_FILE"
      ok "Powerline-Adapter am Kabel: $adapter – unter „Neustart“ in der Web-App: „Nur Powerline“ und „Powerline und Pi“"
    else
      info "Kein Powerline-Adapter am Kabel gefunden, in der Web-App bleibt „Pi neu starten“ (später: sudo heypi powerline suchen)"
    fi
  fi
  chown root:heypi "$ENV_FILE"
  chmod 0640 "$ENV_FILE"
}

install_admin_command() {
  ln -sfn "$INSTALL_ROOT/current/deploy/heypi" "$ADMIN_CMD"
  ok "Befehl heypi ($ADMIN_CMD)"
  ln -sfn "$INSTALL_ROOT/current/deploy/heypi-kiosk" "$MONITOR_CMD"
  ok "Befehl heypi-monitor ($MONITOR_CMD, ohne sudo)"
}

# Bis 0.2.3 startete der Monitor beim Anmelden. Jetzt nur auf Wunsch: Startmenü oder heypi-monitor.
# Ist der Monitor eingerichtet, bringt jedes Update die Einträge im Startmenü auf den neuen Stand (seit der Text-Ansicht zwei).
update_monitor_start() {
  local home
  home="$(getent passwd "$DESKTOP_USER" | cut -d: -f6)"
  [[ -n $home ]] || return 0
  if [[ -f $home/.config/autostart/heypi-monitor.desktop ]]; then
    rm -f "$home/.config/autostart/heypi-monitor.desktop"
    ok "Monitor startet nicht mehr beim Anmelden – öffnen: heypi-monitor oder Startmenü → Zubehör → HeyPi-Monitor"
  fi
  [[ -f $home/.config/heypi/monitor-adresse ]] || return 0
  runuser -u "$DESKTOP_USER" -- env HOME="$home" "$INSTALL_ROOT/current/deploy/heypi-kiosk" menue &&
    ok "Startmenü-Einträge für den Monitor erneuert" ||
    warn "Einträge „HeyPi-Monitor“ im Startmenü fehlen – sudo heypi monitor an"
}

install_service() {
  install -m 0644 "$HERE/heypi.service" "$UNIT"
  # Knopf „Powerline und Pi“ (ohne Adapter „Pi neu starten“): HeyPi legt einen Vermerk an, diese beiden Einheiten starten
  # dann den Pi neu.
  install -m 0644 "$HERE/heypi-neustart.service" "$REBOOT_SERVICE"
  install -m 0644 "$HERE/heypi-neustart.path" "$REBOOT_PATH"
  rm -f "$REBOOT_FILE"
  # Knopf „Nur Powerline“ genauso; der Dienst darf als einziges Recht rohe Netzwerk-Rahmen schicken.
  install -m 0644 "$HERE/heypi-powerline.service" "$POWERLINE_SERVICE"
  install -m 0644 "$HERE/heypi-powerline.path" "$POWERLINE_PATH"
  rm -f "$POWERLINE_FILE"
  systemctl daemon-reload
  systemctl enable heypi.service > /dev/null 2>&1
  systemctl enable --now heypi-neustart.path > /dev/null 2>&1
  systemctl enable --now heypi-powerline.path > /dev/null 2>&1
  systemctl restart heypi.service
  ok "Dienst heypi läuft neu"
}

setup_squeezelite() {
  if systemctl is-enabled --quiet squeezelite.service 2>/dev/null || systemctl is-active --quiet squeezelite.service 2>/dev/null; then
    systemctl stop squeezelite.service 2>/dev/null || true
    systemctl disable squeezelite.service > /dev/null 2>&1 || true
  fi
  systemctl mask squeezelite.service > /dev/null 2>&1
  ok "Systemdienst squeezelite abgeschaltet (maskiert)"

  sed "s/@PLAYER@/$PLAYER_NAME/g" "$HERE/heypi-squeezelite.service" > "$USER_UNIT.neu"
  local changed=yes
  if [[ -f $USER_UNIT ]] && cmp -s "$USER_UNIT.neu" "$USER_UNIT"; then changed=no; fi
  install -m 0644 "$USER_UNIT.neu" "$USER_UNIT"
  rm -f "$USER_UNIT.neu"

  if [[ $(loginctl show-user "$DESKTOP_USER" -p Linger --value 2>/dev/null || echo no) != yes ]]; then
    [[ -n $(state_get linger_vorher) ]] || state_set linger_vorher no
    loginctl enable-linger "$DESKTOP_USER"
    ok "$DESKTOP_USER: Benutzerdienste starten jetzt mit dem Pi (linger)"
  else
    [[ -n $(state_get linger_vorher) ]] || state_set linger_vorher yes
  fi
  local uid
  uid="$(desktop_uid)"
  for ((i = 0; i < 15; i++)); do systemctl is-active --quiet "user@$uid.service" && break; sleep 1; done
  systemctl is-active --quiet "user@$uid.service" || fail "Benutzerdienste von $DESKTOP_USER laufen nicht (user@$uid.service)"
  user_systemctl daemon-reload
  user_systemctl enable heypi-squeezelite.service > /dev/null 2>&1
  # Nur bei Änderungen neu starten: Ein Neustart unterbricht laufende Musik.
  if [[ $changed == yes ]]; then user_systemctl restart heypi-squeezelite.service; else user_systemctl start heypi-squeezelite.service; fi
  ok "squeezelite „$PLAYER_NAME“ läuft als Benutzerdienst von $DESKTOP_USER"
}

# Der Helfer läuft als Desktop-Benutzer (nur der kommt an PipeWire) mit der Gruppe heypi (nur HeyPi kommt an die Steckdose).
setup_volume_helper() {
  if ! command -v wpctl > /dev/null; then
    warn "wpctl fehlt (Paket wireplumber) – HeyPi kann die Lautstärke des Pi nicht regeln"
    return 0
  fi
  local uid percent="" body="" started took
  uid="$(desktop_uid)"
  sed -e "s/@USER@/$DESKTOP_USER/g" -e "s/@UID@/$uid/g" "$HERE/heypi-lautstaerke.service" > "$VOLUME_UNIT.neu"
  install -m 0644 "$VOLUME_UNIT.neu" "$VOLUME_UNIT"
  rm -f "$VOLUME_UNIT.neu"
  systemctl daemon-reload
  systemctl enable heypi-lautstaerke.service > /dev/null 2>&1
  systemctl restart heypi-lautstaerke.service
  for ((i = 0; i < 20; i++)); do
    body="$(curl -fsS --max-time 5 --unix-socket "$VOLUME_SOCKET" http://heypi/lautstaerke 2> /dev/null || true)"
    percent="$(sed -n 's/.*"prozent":\([0-9]*\).*/\1/p' <<< "$body")"
    [[ -n $percent ]] && break
    sleep 0.5
  done
  if [[ -z $percent ]]; then
    warn "Helfer heypi-lautstaerke antwortet nicht: journalctl -u heypi-lautstaerke"
    return 0
  fi
  if [[ $body == *'"stumm":true'* ]]; then
    ok "Lautstärke des Pi lesbar (stumm – Setzen nicht geprüft, damit es stumm bleibt)"
    return 0
  fi
  # Auch Setzen prüfen: derselbe Wert, hörbar ändert sich nichts.
  started="$(date +%s%N)"
  if curl -fsS -o /dev/null --max-time 10 --unix-socket "$VOLUME_SOCKET" -X PUT -H 'Content-Type: application/json' \
    -d "{\"prozent\":$percent}" http://heypi/lautstaerke 2> /dev/null; then
    took=$((($(date +%s%N) - started) / 1000000))
    ok "Lautstärke des Pi über HeyPi regelbar (gerade $percent %, Setzen in $took ms)"
  else
    warn "Lautstärke des Pi lässt sich lesen ($percent %), aber nicht setzen: journalctl -u heypi-lautstaerke"
  fi
}

image_version() { [[ -f $1 ]] && sed -n "s#^Image=$MA_IMAGE_REPO:##p" "$1" | head -n 1 || true; }

setup_music_assistant() {
  install -d -m 0750 "$MA_DATA"
  install -d -m 0755 "$(dirname "$QUADLET")"
  local image=$MA_IMAGE installed wanted
  # Mit `heypi ma-update` neuer gestellte Fassungen bleiben stehen.
  installed="$(image_version "$QUADLET")"
  wanted="${MA_IMAGE##*:}"
  if [[ -n $installed && $installed != "$wanted" && $(printf '%s\n%s\n' "$installed" "$wanted" | sort -V | tail -n 1) == "$installed" ]]; then
    image="$MA_IMAGE_REPO:$installed"
    info "Music Assistant bleibt auf $installed (neuer als $wanted)"
  fi
  sed -e "s#@IMAGE@#$image#" -e "s#@DATA@#$MA_DATA#" "$HERE/music-assistant.container" > "$QUADLET.neu"
  local changed=yes
  if [[ -f $QUADLET ]] && cmp -s "$QUADLET.neu" "$QUADLET"; then changed=no; fi
  mv -f "$QUADLET.neu" "$QUADLET"
  chmod 0644 "$QUADLET"
  if podman image exists "$image"; then
    ok "Abbild vorhanden: $image"
  else
    info "Lade $image (gut 1 GB, dauert einige Minuten) …"
    podman pull "$image"
    ok "Abbild geladen"
  fi
  systemctl daemon-reload
  if [[ $changed == yes ]] || ! systemctl is-active --quiet music-assistant.service; then
    systemctl restart music-assistant.service
    info "Music Assistant startet (beim ersten Mal bis zu zwei Minuten) …"
  fi
  if wait_for_url "$MA_URL/info" 240; then
    ok "Music Assistant läuft ($(curl -fsS "$MA_URL/info" | grep -oE '"server_version": *"[^"]+"' | grep -oE '[0-9][^"]*' || echo '?'))"
  else
    fail "Music Assistant antwortet nicht – nachsehen mit: journalctl -u music-assistant -n 50"
  fi
}

setup_nginx() {
  find_certs || fail "Kein Zertifikat in $CERT_DIR gefunden"
  local port
  port="$(env_get HEYPI_PORT)"
  port="${port:-8930}"
  sed -e "s#@SERVER_NAME@#$SERVER_NAME#g" -e "s#@CERT@#$CERT_FILE#" -e "s#@KEY@#$KEY_FILE#" -e "s#@PORT@#$port#" \
    "$HERE/nginx-site.conf" > "$NGINX_SITE.neu"
  # Ohne IPv6 im Kernel würde nginx an „listen [::]“ scheitern.
  [[ -f /proc/net/if_inet6 ]] || sed -i '/listen \[::\]/d' "$NGINX_SITE.neu"
  local backup=""
  if [[ -f $NGINX_SITE ]]; then
    backup="$NGINX_SITE.vorher"
    cp -a "$NGINX_SITE" "$backup"
  fi
  mv -f "$NGINX_SITE.neu" "$NGINX_SITE"
  ln -sfn "$NGINX_SITE" "$NGINX_LINK"
  if ! nginx -t > /dev/null 2>&1; then
    nginx -t || true
    if [[ -n $backup ]]; then mv -f "$backup" "$NGINX_SITE"; else rm -f "$NGINX_LINK" "$NGINX_SITE"; fi
    fail "nginx lehnt die Seite ab – nichts geändert, die alte Fassung ist zurück"
  fi
  rm -f "$backup"
  systemctl reload nginx
  ok "nginx: https://$SERVER_NAME → 127.0.0.1:$port"
}

rollback_release() {
  if [[ -n ${PREVIOUS_RELEASE:-} && $PREVIOUS_RELEASE != "releases/$VERSION" && -d $INSTALL_ROOT/$PREVIOUS_RELEASE ]]; then
    ln -sfn "$PREVIOUS_RELEASE" "$INSTALL_ROOT/current.neu"
    mv -Tf "$INSTALL_ROOT/current.neu" "$INSTALL_ROOT/current"
    systemctl restart heypi.service || true
    printf '  ↩ zurück auf %s\n' "$PREVIOUS_RELEASE"
  fi
}

verify() {
  local port token status
  port="$(env_get HEYPI_PORT)"
  port="${port:-8930}"
  if wait_for_url "http://127.0.0.1:$port/api/gesund" 30; then
    ok "HeyPi antwortet auf 127.0.0.1:$port"
    local reboot_button="Pi neu starten"
    [[ -n $(env_get HEYPI_POWERLINE) ]] && reboot_button="Powerline und Pi"
    if systemctl is-active --quiet heypi-neustart.path; then
      ok "Knopf „$reboot_button“ bereit"
    else
      warn "Knopf „$reboot_button“ ist nicht bereit – systemctl status heypi-neustart.path"
    fi
    verify_powerline
  else
    journalctl -u heypi -n 20 --no-pager || true
    rollback_release
    fail "HeyPi startet nicht (siehe oben)"
  fi
  if curl -fsS -o /dev/null --max-time 5 --resolve "$SERVER_NAME:443:127.0.0.1" "https://$SERVER_NAME/api/gesund"; then
    ok "https://$SERVER_NAME antwortet (auf dem Pi geprüft)"
  else
    warn "https://$SERVER_NAME antwortet auf dem Pi nicht – nginx-Fehlerprotokoll prüfen"
  fi
  MA_SETUP_DONE=no
  # Ohne Konto antwortet Music Assistant auf jeden Befehl mit 503 („Setup required“), sonst mit 401 (kein Schlüssel).
  status="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$MA_URL/api" -H 'Content-Type: application/json' -d '{"message_id":"1","command":"players/all","args":{}}' || true)"
  if [[ $status == 503 ]]; then
    info "Music Assistant hat noch kein Konto"
  else
    MA_SETUP_DONE=yes
    ok "Music Assistant hat ein Konto"
  fi
  MA_TOKEN_SET=no
  [[ -n $(env_get MA_TOKEN) ]] && MA_TOKEN_SET=yes
  if [[ $MA_TOKEN_SET == yes ]]; then
    token="$(env_get HEYPI_TOKEN)"
    if curl -fsS --max-time 10 -H "Authorization: Bearer $token" "http://127.0.0.1:$port/api/status" | grep -q '"erreichbar":true'; then
      ok "HeyPi erreicht Music Assistant und den Lautsprecher „$PLAYER_NAME“"
    else
      warn "HeyPi erreicht Music Assistant oder den Lautsprecher noch nicht: sudo heypi status"
    fi
  fi
}

# Nur nachfragen: Antwortet der Adapter, den der Knopf neu starten würde? (Die Versionsfrage ändert nichts.)
verify_powerline() {
  [[ -n $(env_get HEYPI_POWERLINE) ]] || return 0
  if ! systemctl is-active --quiet heypi-powerline.path; then
    warn "Knopf „Nur Powerline“ ist nicht bereit – systemctl status heypi-powerline.path"
  elif HEYPI_POWERLINE="$(env_get HEYPI_POWERLINE)" "$POWERLINE_PROGRAM" probe > /dev/null 2>&1; then
    ok "Knopf „Nur Powerline“ bereit, der Adapter antwortet"
  else
    warn "Knopf „Nur Powerline“ bereit, aber der Adapter antwortet gerade nicht – sudo heypi powerline"
  fi
}

summary() {
  local ip
  ip="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
  printf '\n✓ HeyPi %s ist eingerichtet.\n' "$VERSION"
  if [[ $MA_SETUP_DONE == no || $MA_TOKEN_SET == no ]]; then
    printf '\nAls Nächstes (ausführlich in docs/EINRICHTUNG.md):\n'
    if [[ $MA_SETUP_DONE == no ]]; then
      printf '  1. Innerhalb von 15 Minuten im Browser http://%s:8095 öffnen und das Konto für Music Assistant anlegen.\n' "${ip:-<pi>}"
      printf '     Zu spät? sudo heypi neustart – dann läuft die Frist neu.\n'
      printf '  2. Dort Apple Music als Musikanbieter hinzufügen und mit der Apple-ID anmelden.\n'
      printf '  3. sudo heypi ma-schluessel – verbindet HeyPi mit Music Assistant.\n'
    else
      printf '  1. sudo heypi ma-schluessel – verbindet HeyPi mit Music Assistant.\n'
    fi
    printf '  Danach: sudo heypi schluessel – Zugangsschlüssel und Link für Web-App und Kurzbefehl.\n'
  else
    printf '  Stand: sudo heypi status · Schlüssel: sudo heypi schluessel\n'
    printf '  Monitor: sudo heypi kalender (Kalender eintragen) · sudo heypi monitor an (einrichten) · heypi-monitor (öffnen)\n'
  fi
  ((WARNINGS)) && printf '\n%s Hinweis(e) oben beachten.\n' "$WARNINGS"
  printf 'Protokoll: %s/einrichtung.log\n' "$LOG_DIR"
}

install_all() {
  step "1/8 Voraussetzungen"
  check_release
  check_system
  check_nginx
  check_ports
  check_disk
  ((PROBLEMS == 0)) || fail "$PROBLEMS Problem(e) – nichts geändert. Einzelheiten: sudo bash $0 pruefen"
  step "2/8 Pakete"
  install_packages
  step "3/8 HeyPi-Programm"
  ensure_user
  install_release
  ensure_env
  install_admin_command
  update_monitor_start
  step "4/8 Dienst heypi"
  install_service
  step "5/8 Ton: squeezelite und Lautstärke"
  setup_squeezelite
  setup_volume_helper
  step "6/8 Music Assistant"
  setup_music_assistant
  step "7/8 nginx"
  setup_nginx
  step "8/8 Prüfen"
  verify
  state_set version "$VERSION"
  state_set desktop_user "$DESKTOP_USER"
  summary
}

# ---------------------------------------------------------------------------------------------------------------
# Entfernen

uninstall_all() {
  step "HeyPi entfernen${ALLES:+ ($ALLES)}"
  if [[ -f $UNIT ]]; then
    systemctl disable --now heypi.service > /dev/null 2>&1 || true
    rm -f "$UNIT"
    ok "Dienst heypi entfernt"
  fi
  if [[ -f $VOLUME_UNIT ]]; then
    systemctl disable --now heypi-lautstaerke.service > /dev/null 2>&1 || true
    rm -f "$VOLUME_UNIT"
    ok "Helfer heypi-lautstaerke entfernt"
  fi
  if [[ -f $REBOOT_PATH || -f $REBOOT_SERVICE ]]; then
    systemctl disable --now heypi-neustart.path > /dev/null 2>&1 || true
    rm -f "$REBOOT_PATH" "$REBOOT_SERVICE"
    ok "Knopf „Powerline und Pi“ bzw. „Pi neu starten“ entfernt"
  fi
  if [[ -f $POWERLINE_PATH || -f $POWERLINE_SERVICE ]]; then
    systemctl disable --now heypi-powerline.path > /dev/null 2>&1 || true
    systemctl stop heypi-powerline.service > /dev/null 2>&1 || true
    rm -f "$POWERLINE_PATH" "$POWERLINE_SERVICE"
    ok "Knopf „Nur Powerline“ entfernt"
  fi
  rm -f "$ADMIN_CMD" "$MONITOR_CMD"
  local home
  home="$(getent passwd "$DESKTOP_USER" | cut -d: -f6)"
  if [[ -n $home ]]; then
    # Die Einträge im Startmenü zeigen sonst ins Leere.
    rm -f "$home/.local/share/applications/heypi-monitor.desktop" "$home/.local/share/applications/heypi-monitor-text.desktop"
  fi
  if [[ -e $NGINX_LINK || -e $NGINX_SITE ]]; then
    rm -f "$NGINX_LINK" "$NGINX_SITE"
    if nginx -t > /dev/null 2>&1; then systemctl reload nginx; fi
    ok "nginx-Seite $SERVER_NAME entfernt"
  fi
  if id "$DESKTOP_USER" > /dev/null 2>&1 && systemctl is-active --quiet "user@$(desktop_uid).service"; then
    user_systemctl disable --now heypi-squeezelite.service > /dev/null 2>&1 || true
  fi
  if [[ -f $USER_UNIT ]]; then
    rm -f "$USER_UNIT"
    user_systemctl daemon-reload > /dev/null 2>&1 || true
    ok "squeezelite-Benutzerdienst entfernt"
  fi
  systemctl unmask squeezelite.service > /dev/null 2>&1 || true
  systemctl disable squeezelite.service > /dev/null 2>&1 || true
  if [[ $(state_get linger_vorher) == no ]]; then
    loginctl disable-linger "$DESKTOP_USER" 2>/dev/null || true
    ok "linger für $DESKTOP_USER wieder aus"
  fi
  if [[ -f $QUADLET ]]; then
    local image
    image="$(sed -n 's/^Image=//p' "$QUADLET" | head -n 1)"
    systemctl stop music-assistant.service 2>/dev/null || true
    rm -f "$QUADLET"
    systemctl daemon-reload
    podman rm -f music-assistant > /dev/null 2>&1 || true
    ok "Music Assistant gestoppt und entfernt"
    if [[ $ALLES == --alles && -n $image ]]; then
      podman rmi -f "$image" > /dev/null 2>&1 || true
      ok "Abbild $image gelöscht"
    fi
  fi
  systemctl daemon-reload
  rm -rf "${INSTALL_ROOT:?}"
  ok "Programm $INSTALL_ROOT entfernt"
  if [[ $ALLES == --alles ]]; then
    rm -rf "${MA_DATA:?}" "${HEYPI_DATA:?}" "${ENV_DIR:?}" "${POWERLINE_DATA:?}"
    userdel heypi 2>/dev/null || true
    ok "Einstellungen, Countdown, letzter Powerline-Neustart, Music-Assistant-Daten und Benutzer heypi gelöscht"
  else
    info "Bleiben für eine neue Einrichtung: $ENV_FILE (Schlüssel), $HEYPI_DATA (Countdown), $MA_DATA (Music Assistant)"
  fi
  local packages
  packages="$(state_get pakete | xargs)"
  [[ -n $packages ]] && info "Von HeyPi installierte Pakete (bleiben): $packages – entfernen mit: sudo apt remove $packages"
  if [[ $ALLES == --alles ]]; then
    rm -f "$STATE_FILE"
    rmdir "$STATE_DIR" 2>/dev/null || true
  fi
  printf '\n✓ HeyPi ist entfernt.\n'
}

case "$MODE" in
  installieren)
    require_root
    start_log
    install_all
    ;;
  pruefen)
    require_root
    start_log
    check_all
    ;;
  zurueck)
    require_root
    [[ -z $ALLES || $ALLES == --alles ]] || fail "Unbekannte Angabe: $ALLES (nur --alles)"
    start_log
    uninstall_all
    ;;
  hilfe | -h | --help)
    usage
    ;;
  *)
    usage
    exit 2
    ;;
esac
