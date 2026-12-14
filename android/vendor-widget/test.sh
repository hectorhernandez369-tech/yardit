#!/usr/bin/env bash
# Run after build.sh with the same absolute WIDGET_BUILD_DIR.
set -euo pipefail
cd "$(dirname "$0")"
SRC="$PWD"
: "${WIDGET_BUILD_DIR:?Use the build.sh output directory}"
CLASSES=$(cat "$WIDGET_BUILD_DIR/lastbuild")
PLATFORM="${ANDROID_JAR:-$ANDROID_HOME/platforms/android-36/android.jar}"
RUN="$WIDGET_BUILD_DIR/test"
mkdir -p "$RUN/classes/com/android/tools"
cd "$RUN"
mvn -B -f "$SRC/tests/pom.xml" org.apache.maven.plugins:maven-dependency-plugin:3.8.1:copy-dependencies -DoutputDirectory="$RUN/lib"
for dep in lib/*.aar; do unzip -p "$dep" classes.jar > "${dep%.aar}.jar"; done
printf 'android_merged_manifest=%s/AndroidManifest.xml\nandroid_resource_apk=%s/base.apk\nandroid_custom_package=app.yardit.vendorpilot\nandroid_merged_resources=%s/res\n' \
 "$SRC" "$CLASSES" "$SRC" >classes/com/android/tools/test_config.properties
CP="$CLASSES/classes:$(printf '%s:' lib/*.jar)$PLATFORM"
java -m jdk.compiler/com.sun.tools.javac.Main -proc:none -cp "$CP" -d classes "$SRC"/tests/*.java
java -Xmx1600m -Djava.awt.headless=true -Drobolectric.dependency.repo.url=https://repo.maven.apache.org/maven2 \
 -cp "classes:$CP" org.junit.runner.JUnitCore app.yardit.vendorpilot.VendorWidgetTest
