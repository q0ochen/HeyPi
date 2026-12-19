#!/bin/sh
# Verkleinert DejaVu Sans Mono (normal und fett) auf die Zeichen in src/konsole/schrift/zeichen.json – für die Konsole am
# Fernseher. Braucht die Schrift aus Debian/Ubuntu (fonts-dejavu-mono bzw. fonts-dejavu-core) und fonttools mit brotli
# (pip install fonttools brotli). Die Lizenz steht in der Schrift (Name 13) und in LICENSE-DejaVu.txt.
set -eu
cd "$(dirname "$0")/.."
source_dir=${DEJAVU_DIR:-/usr/share/fonts/truetype/dejavu}
target=src/konsole/schrift
# shellcheck disable=SC2016 # JavaScript-Vorlage, keine Shell-Variable
unicodes=$(node -p 'require("./src/konsole/schrift/zeichen.json").bereiche.map(([von, bis]) => `U+${von}-${bis}`).join(",")')
for name in DejaVuSansMono DejaVuSansMono-Bold; do
  pyftsubset "$source_dir/$name.ttf" \
    --unicodes="$unicodes" \
    --flavor=woff2 \
    --layout-features='' \
    --no-hinting \
    --desubroutinize \
    --name-IDs='*' \
    --name-languages='*' \
    --output-file="$target/$name.woff2"
done
python3 -c 'from fontTools.ttLib import TTFont; import sys; print(TTFont(sys.argv[1])["name"].getName(13, 3, 1, 0x409))' \
  "$source_dir/DejaVuSansMono.ttf" > "$target/LICENSE-DejaVu.txt"
ls -l "$target"
