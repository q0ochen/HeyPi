#!/bin/sh
# Erzeugt Banner (320 × 180) und Symbol (96 × 96) der TV-App aus den SVG-Dateien – braucht rsvg-convert (librsvg2-bin)
# und die Schriften DejaVu Sans und DejaVu Sans Mono. Die PNG-Dateien liegen im Repo; nur nach Änderungen neu erzeugen.
set -eu
cd "$(dirname "$0")/.."
rsvg-convert -w 320 -h 180 grafik/banner.svg -o res/drawable-xhdpi/banner.png
rsvg-convert -w 96 -h 96 ../packages/web/public/icons/app-icon.svg -o res/drawable-xhdpi/icon.png
