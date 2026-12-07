#!/bin/sh
# Erzeugt die PNG-Icons aus public/icons/app-icon.svg (braucht rsvg-convert aus librsvg2-bin).
# Das iPhone rundet die Ecken selbst ab und will ein volles Quadrat ohne Transparenz.
set -eu
cd "$(dirname "$0")/../public"
rsvg-convert -w 512 -h 512 icons/app-icon.svg -o icons/icon-512.png
rsvg-convert -w 192 -h 192 icons/app-icon.svg -o icons/icon-192.png
rsvg-convert -w 32 -h 32 icons/app-icon.svg -o favicon.png
sed 's/ rx="112"//' icons/app-icon.svg | rsvg-convert -w 180 -h 180 -o apple-touch-icon.png
