#!/bin/bash
# Baut aus einrichten.sh, web/ und pi/ ein einziges Skript zum Hinlegen auf dem Pi: release/statusmonitor-einrichten.sh
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
ziel="${1:-../release/statusmonitor-einrichten.sh}"; mkdir -p "$(dirname "$ziel")"
python3 - "$ziel" <<'PY'
import pathlib, re, sys
vorlage = pathlib.Path("einrichten.sh").read_text(encoding="utf-8")
teile = ['  mkdir -p "$T/web/daten" "$T/pi"\n']
for pfad in sorted(p for wurzel in ("web", "pi") for p in pathlib.Path(wurzel).rglob("*") if p.is_file()):
    text = pfad.read_text(encoding="utf-8")
    marke = "ENDE_" + re.sub(r"\W+", "_", pfad.name.upper()).strip("_")
    assert text.endswith("\n") and not re.search(rf"^{marke}$", text, re.M), pfad
    teile.append(f"cat > \"$T/{pfad}\" <<'{marke}'\n{text}{marke}\n")
neu, n = re.subn(r"  # @EINBETTEN@.*?(?=^\}$)", lambda _: "".join(teile), vorlage, count=1, flags=re.S | re.M)
assert n == 1
pathlib.Path(sys.argv[1]).write_text(neu, encoding="utf-8")
PY
bash -n "$ziel"; sha256sum "$ziel"
