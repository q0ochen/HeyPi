#!/usr/bin/env bash
# Baut die TV-App „HeyPi“ (eine Activity mit WebView für /konsole) ohne Gradle – mit aapt2, javac, d8, zipalign und
# apksigner aus dem Android-SDK. Ergebnis: tv/build/heypi-konsole-<Version>.apk (Version aus package.json).
#
#   ANDROID_HOME=/pfad/zum/sdk tv/build.sh
#
# Braucht: JDK 17 oder neuer, Node (für die Version) und im SDK build-tools;35.0.0 und platforms;android-35.
# Signatur: Mit KONSOLE_KEYSTORE (Datei), KONSOLE_KEYSTORE_PASSWORT und KONSOLE_KEY_ALIAS (dazu ggf.
# KONSOLE_KEY_PASSWORT) ein fester Schlüssel – dann lässt sich die App später über die alte hinweg installieren.
# Ohne diese Angaben: ein Schlüssel nur für diesen Bau (eine neue Fassung braucht dann vorher adb uninstall).
# Deutsche Anführungszeichen („…“) stehen absichtlich in Texten.
# shellcheck disable=SC1111
set -Eeuo pipefail
cd "$(dirname "$0")"

SDK=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
BUILD_TOOLS=${BUILD_TOOLS:-35.0.0}
PLATFORM=${PLATFORM:-android-35}
MIN_SDK=23
TARGET_SDK=35
[[ -n $SDK ]] || { echo "✗ ANDROID_HOME fehlt (Ordner des Android-SDK)" >&2; exit 1; }
TOOLS="$SDK/build-tools/$BUILD_TOOLS"
ANDROID_JAR="$SDK/platforms/$PLATFORM/android.jar"
if [[ ! -x $TOOLS/aapt2 || ! -f $ANDROID_JAR ]]; then
  echo "✗ Im SDK fehlen build-tools;$BUILD_TOOLS oder platforms;$PLATFORM (sdkmanager --install …)" >&2
  exit 1
fi

VERSION=$(node -p 'require("../package.json").version')
[[ $VERSION =~ ^([0-9]+)\.([0-9]+)\.([0-9]+)$ ]] || { echo "✗ Version „$VERSION“ ist nicht X.Y.Z" >&2; exit 1; }
# 0.2.10 → 210; jede HeyPi-Fassung hat eine größere Nummer.
CODE=$((BASH_REMATCH[1] * 10000 + BASH_REMATCH[2] * 100 + BASH_REMATCH[3]))
OUT=build
APK="$OUT/heypi-konsole-$VERSION.apk"
rm -rf "$OUT"
mkdir -p "$OUT/classes" "$OUT/gen" "$OUT/dex" "$OUT/test"

echo "· Adressregeln prüfen"
javac --release 11 -encoding UTF-8 -Xlint:all -Werror -d "$OUT/test" src/eu/e_ip/heypi/Adresse.java test/eu/e_ip/heypi/AdresseTest.java
java -Dstdout.encoding=UTF-8 -Dstderr.encoding=UTF-8 -Dsun.stdout.encoding=UTF-8 -Dsun.stderr.encoding=UTF-8 -cp "$OUT/test" eu.e_ip.heypi.AdresseTest

echo "· Ressourcen"
"$TOOLS/aapt2" compile --dir res -o "$OUT/res.zip"
"$TOOLS/aapt2" link -I "$ANDROID_JAR" --manifest AndroidManifest.xml --java "$OUT/gen" \
  --min-sdk-version "$MIN_SDK" --target-sdk-version "$TARGET_SDK" --version-code "$CODE" --version-name "$VERSION" \
  -o "$OUT/app.apk" "$OUT/res.zip"

echo "· Java übersetzen"
javac --release 11 -encoding UTF-8 -Xlint:all,-options,-processing -Werror -classpath "$ANDROID_JAR" -d "$OUT/classes" \
  src/eu/e_ip/heypi/*.java "$OUT/gen/eu/e_ip/heypi/R.java"
mapfile -t classes < <(find "$OUT/classes" -name '*.class')
"$TOOLS/d8" --release --min-api "$MIN_SDK" --lib "$ANDROID_JAR" --output "$OUT/dex" "${classes[@]}"
(cd "$OUT/dex" && zip -q -X ../app.apk classes.dex)
"$TOOLS/zipalign" -p -f 4 "$OUT/app.apk" "$OUT/aligned.apk"

echo "· Starteinträge prüfen"
badging=$("$TOOLS/aapt2" dump badging "$OUT/aligned.apk")
grep -q '^leanback-launchable-activity:' <<< "$badging" ||
  { echo "✗ Starteintrag für Google TV fehlt (LEANBACK_LAUNCHER im Manifest)" >&2; exit 1; }
grep -q '^launchable-activity:' <<< "$badging" ||
  { echo "✗ Starteintrag für Fire TV fehlt (LAUNCHER im Manifest)" >&2; exit 1; }

echo "· Signieren"
if [[ -n ${KONSOLE_KEYSTORE:-} ]]; then
  [[ -f $KONSOLE_KEYSTORE && -n ${KONSOLE_KEYSTORE_PASSWORT:-} && -n ${KONSOLE_KEY_ALIAS:-} ]] ||
    { echo "✗ KONSOLE_KEYSTORE braucht die Datei, KONSOLE_KEYSTORE_PASSWORT und KONSOLE_KEY_ALIAS" >&2; exit 1; }
  export KONSOLE_KEY_PASSWORT=${KONSOLE_KEY_PASSWORT:-$KONSOLE_KEYSTORE_PASSWORT}
  keystore=$KONSOLE_KEYSTORE
  alias=$KONSOLE_KEY_ALIAS
  echo "  fester Schlüssel ($alias)"
else
  keystore="$OUT/nur-dieser-bau.jks"
  alias=heypi
  KONSOLE_KEYSTORE_PASSWORT=$(head -c 18 /dev/urandom | base64 | tr -d '/+=\n')
  KONSOLE_KEY_PASSWORT=$KONSOLE_KEYSTORE_PASSWORT
  export KONSOLE_KEYSTORE_PASSWORT KONSOLE_KEY_PASSWORT
  keytool -genkeypair -keystore "$keystore" -storetype PKCS12 -storepass:env KONSOLE_KEYSTORE_PASSWORT \
    -alias "$alias" -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=HeyPi-Konsole (nur dieser Bau)" 2> /dev/null
  echo "  Schlüssel nur für diesen Bau – vor einer neuen Fassung: adb uninstall eu.e_ip.heypi"
fi
"$TOOLS/apksigner" sign --ks "$keystore" --ks-pass env:KONSOLE_KEYSTORE_PASSWORT --ks-key-alias "$alias" \
  --key-pass env:KONSOLE_KEY_PASSWORT --out "$APK" "$OUT/aligned.apk"
"$TOOLS/apksigner" verify "$APK"
[[ $keystore == "$OUT/nur-dieser-bau.jks" ]] && rm -f "$keystore"
(cd "$OUT" && sha256sum "$(basename "$APK")" > "$(basename "$APK").sha256")
echo "✓ $APK ($(du -k "$APK" | cut -f1) KB, versionCode $CODE)"
