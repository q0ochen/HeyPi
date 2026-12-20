#!/bin/sh
# Erzeugt Banner (320 × 180, Google TV) und Symbol (96 × 96, ohne Kachel für Fire TV) der TV-App aus den SVG-Dateien – braucht rsvg-convert (librsvg2-bin)
# und die Schriften DejaVu Sans und DejaVu Sans Mono. Die PNG-Dateien liegen im Repo; nur nach Änderungen neu erzeugen.
set -eu
cd "$(dirname "$0")/.."
rsvg-convert -w 320 -h 180 grafik/banner.svg -o res/drawable-xhdpi/banner.png
rsvg-convert -w 96 -h 96 grafik/symbol.svg -o res/drawable-xhdpi/icon.png
