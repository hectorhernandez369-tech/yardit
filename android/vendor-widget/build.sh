#!/usr/bin/env bash
# Internal APK only. Generated files and the temporary signing key stay outside this tree.
set -eu
cd "$(dirname "$0")"
: "${ANDROID_HOME:?Set ANDROID_HOME to an Android SDK with API 36 and Build Tools 36}"
BT="${BUILD_TOOLS:-$ANDROID_HOME/build-tools/36.0.0}"
PLATFORM="${ANDROID_JAR:-$ANDROID_HOME/platforms/android-36/android.jar}"
OUT="${WIDGET_BUILD_DIR:-$(mktemp -d)}"
mkdir -p "$OUT"
TMP=$(mktemp -d "$OUT/objects.XXXXXX")
mkdir -p "$TMP/classes" "$TMP/gen" "$TMP/dex"
"$BT/aapt2" compile --dir res -o "$TMP/res.zip"
"$BT/aapt2" link -I "$PLATFORM" --manifest AndroidManifest.xml --java "$TMP/gen" -o "$TMP/base.apk" "$TMP/res.zip"
java -m jdk.compiler/com.sun.tools.javac.Main -proc:none -encoding UTF-8 -source 8 -target 8 -Xlint:-options -bootclasspath "$BT/core-lambda-stubs.jar:$PLATFORM" \
  -d "$TMP/classes" "$TMP/gen/app/yardit/vendorpilot/R.java" src/*.java
java -m jdk.jartool/sun.tools.jar.Main cf "$TMP/code.jar" -C "$TMP/classes" .
"$BT/d8" --lib "$PLATFORM" --min-api 26 --output "$TMP/dex" "$TMP/code.jar"
(cd "$TMP/dex"; zip -q -0 "$TMP/base.apk" classes.dex)
"$BT/zipalign" -f -p 4 "$TMP/base.apk" "$TMP/aligned.apk"
if [ ! -f "$OUT/test-key.p12" ]; then
  keytool -genkeypair -alias widget -keyalg RSA -keysize 3072 -validity 1800 \
    -keystore "$OUT/test-key.p12" -storepass android -dname "CN=Yardit Local Test" -noprompt
fi
APK="$OUT/Yardit_Vendor_Widget_Test.apk"
"$BT/apksigner" sign --ks "$OUT/test-key.p12" --ks-pass pass:android --out "$APK" "$TMP/aligned.apk"
"$BT/apksigner" verify --verbose "$APK"
echo "$TMP" > "$OUT/lastbuild"
echo "$APK"
