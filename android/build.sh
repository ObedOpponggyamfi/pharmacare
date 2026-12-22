#!/bin/bash
# Builds and signs PharmaCare.apk. Needs: openjdk, aapt, dalvik-exchange, zipalign, apksigner, android-sdk-platform-23 (all in Ubuntu apt).
set -e
cd "$(dirname "$0")"
unset JAVA_TOOL_OPTIONS
JAR=/usr/lib/android-sdk/platforms/android-23/android.jar
rm -rf build; mkdir -p build/stubs build/classes
javac -nowarn --release 8 -version >/dev/null 2>&1 || true
javac -nowarn -Xlint:-options -source 8 -target 8 -bootclasspath $JAR -d build/stubs stubs/android/webkit/*.java
javac -nowarn -Xlint:-options -source 8 -target 8 -bootclasspath $JAR -cp build/stubs -d build/classes src/com/pharmacare/manager/*.java
dalvik-exchange --dex --min-sdk-version=24 --output=build/classes.dex build/classes
aapt package -f -M AndroidManifest.xml -S res -A assets -I $JAR -0 arsc -0 wasm -F build/u.apk
(cd build && aapt add u.apk classes.dex >/dev/null)
zipalign -f -p 4 build/u.apk build/a.apk
[ -f release.jks ] || { echo "release.jks missing: updates must be signed with the original key"; exit 1; }
PW=$(cat keystore-password.txt)
apksigner sign --ks release.jks --ks-pass pass:$PW --min-sdk-version 24 --out PharmaCare.apk build/a.apk
apksigner verify --min-sdk-version 24 -v PharmaCare.apk | head -6
