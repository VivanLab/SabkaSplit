#!/bin/bash
# Manual TWA APK build (Gradle daemon cannot use network in this VM).
# Uses Bubblewrap-generated project + androidbrowserhelper 2.5.0 AARs
# downloaded by curl. Produces signed release APK + AAB in manual/out/.
set -euo pipefail
cd "$(dirname "$0")"
ANDROID_DIR="$(cd .. && pwd)"
SDK=/home/hatch/workspace/tools/android/sdk
BT=$SDK/build-tools/36.1.0
JAVA_HOME=/home/hatch/workspace/tools/android/jdk-17.0.21.1+2
export PATH=$JAVA_HOME/bin:$PATH
WORK=$PWD/work
rm -rf "$WORK" out
mkdir -p "$WORK/extracted" "$WORK/compiled" "$WORK/gen" "$WORK/classes" "$WORK/dex" out

# --- extract AARs ---
PACKAGES=""
JARS=""
RES_ZIPS=""
for aar in deps/*.aar; do
  name=$(basename "$aar" .aar)
  mkdir -p "$WORK/extracted/$name"
  unzip -q -o "$aar" -d "$WORK/extracted/$name"
  if [ -f "$WORK/extracted/$name/classes.jar" ]; then
    JARS="$JARS $WORK/extracted/$name/classes.jar"
  fi
  pkg=$(grep -oE 'package="[^"]+"' "$WORK/extracted/$name/AndroidManifest.xml" | head -1 | cut -d'"' -f2 || true)
  if [ -n "$pkg" ]; then PACKAGES="$PACKAGES:$pkg"; fi
  if [ -d "$WORK/extracted/$name/res" ]; then
    "$BT/aapt2" compile --dir "$WORK/extracted/$name/res" -o "$WORK/compiled/$name.zip"
    RES_ZIPS="$RES_ZIPS $WORK/compiled/$name.zip"
  fi
done
for jar in deps/*.jar; do JARS="$JARS $PWD/$jar"; done
PACKAGES="${PACKAGES#:}"
echo "library packages: $PACKAGES"

# --- app resources: generated res + values normally injected by Gradle ---
cp -r "$ANDROID_DIR/app/src/main/res" "$WORK/res"
cat > "$WORK/res/values/twa_values.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<resources>
  <string name="appName">SabkaSplit</string>
  <string name="launcherName">SabkaSplit</string>
  <string name="launchUrl">https://travel-khata.wingames.workers.dev/</string>
  <string name="hostName">travel-khata.wingames.workers.dev</string>
  <string name="webManifestUrl">https://travel-khata.wingames.workers.dev/manifest.webmanifest</string>
  <string name="generatorApp">bubblewrap-cli</string>
  <string name="providerAuthority">com.travelkhata.app.fileprovider</string>
  <string name="fallbackType">customtabs</string>
  <string name="orientation">portrait</string>
  <color name="colorPrimary">#FD7A2E</color>
  <color name="colorPrimaryDark">#FD7A2E</color>
  <color name="navigationColor">#FD7A2E</color>
  <color name="navigationColorDark">#FD7A2E</color>
  <color name="navigationDividerColor">#FD7A2E</color>
  <color name="navigationDividerColorDark">#FD7A2E</color>
  <color name="backgroundColor">#FD7A2E</color>
  <integer name="splashScreenFadeOutDuration">300</integer>
  <bool name="enableNotification">false</bool>
</resources>
EOF
# colors.xml from template may duplicate ours; check
if grep -q 'name="colorPrimary"' "$WORK/res/values/colors.xml" 2>/dev/null; then
  python3 - <<'PY'
import re
p='work/res/values/twa_values.xml'; s=open(p).read()
s=re.sub(r'\s*<color name="(colorPrimary|colorPrimaryDark|navigationColor|navigationColorDark|navigationDividerColor|navigationDividerColorDark|backgroundColor)">[^<]*</color>','',s)
open(p,'w').write(s)
print('deduped colors (template colors.xml wins)')
PY
fi
"$BT/aapt2" compile --dir "$WORK/res" -o "$WORK/compiled/app.zip"

# --- manifest: generated one + exported flags required by targetSdk 36 ---
cp "$ANDROID_DIR/app/src/main/AndroidManifest.xml" "$WORK/AndroidManifest.xml"
python3 - <<'PY'
p='work/AndroidManifest.xml'; s=open(p).read()
s=s.replace('<activity android:name="com.google.androidbrowserhelper.trusted.FocusActivity" />',
            '<activity android:name="com.google.androidbrowserhelper.trusted.FocusActivity" android:exported="false" />')
s=s.replace('''<activity android:name="com.google.androidbrowserhelper.trusted.WebViewFallbackActivity"
            android:configChanges="orientation|screenSize" />''',
            '''<activity android:name="com.google.androidbrowserhelper.trusted.WebViewFallbackActivity"
            android:exported="false"
            android:configChanges="orientation|screenSize" />''')
open(p,'w').write(s)
print('manifest patched')
PY

# --- link resources (APK + proto for AAB) ---
"$BT/aapt2" link -o "$WORK/unsigned.apk" \
  -I "$SDK/platforms/android-36/android.jar" \
  --manifest "$WORK/AndroidManifest.xml" \
  --java "$WORK/gen" \
  --extra-packages "$PACKAGES" \
  --min-sdk-version 24 --target-sdk-version 36 \
  --version-code 2 --version-name 1.1.0 \
  --auto-add-overlay \
  "$WORK/compiled/app.zip" $RES_ZIPS
"$BT/aapt2" link --proto-format -o "$WORK/base-proto.apk" \
  -I "$SDK/platforms/android-36/android.jar" \
  --manifest "$WORK/AndroidManifest.xml" \
  --extra-packages "$PACKAGES" \
  --min-sdk-version 24 --target-sdk-version 36 \
  --version-code 2 --version-name 1.1.0 \
  --auto-add-overlay \
  "$WORK/compiled/app.zip" $RES_ZIPS
echo "aapt2 link ok"

# --- compile java ---
find "$WORK/gen" "$ANDROID_DIR/app/src/main/java" -name "*.java" > "$WORK/sources.txt"
CP=$(echo $JARS | tr ' ' ':')
javac -source 8 -target 8 -bootclasspath "$SDK/platforms/android-36/android.jar" \
  -cp "$CP" -d "$WORK/classes" @"$WORK/sources.txt"
echo "javac ok"

# --- dex ---
"$BT/d8" --release --min-api 24 --lib "$SDK/platforms/android-36/android.jar" \
  --output "$WORK/dex" $(find "$WORK/classes" -name "*.class") $JARS
echo "d8 ok: $(ls $WORK/dex)"

# --- package + align + sign APK ---
cp "$WORK/unsigned.apk" "$WORK/with-dex.apk"
(cd "$WORK/dex" && zip -q "$WORK/with-dex.apk" classes*.dex)
"$BT/zipalign" -f -p 4 "$WORK/with-dex.apk" "$WORK/aligned.apk"
PW=$(cat "$ANDROID_DIR/signing/keystore-password.txt")
"$BT/apksigner" sign --ks "$ANDROID_DIR/signing/travel-khata-release.keystore" \
  --ks-key-alias travelkhata --ks-pass "pass:$PW" --key-pass "pass:$PW" \
  --out out/SabkaSplit.apk "$WORK/aligned.apk"
"$BT/apksigner" verify --verbose out/SabkaSplit.apk | head -8
echo "APK done"

# --- AAB via bundletool ---
if [ -f bundletool.jar ]; then
  mkdir -p "$WORK/module/manifest" "$WORK/module/dex"
  (cd "$WORK" && unzip -q -o base-proto.apk -d proto-extracted)
  cp "$WORK/proto-extracted/AndroidManifest.xml" "$WORK/module/manifest/"
  cp "$WORK/proto-extracted/resources.pb" "$WORK/module/" 2>/dev/null || true
  cp -r "$WORK/proto-extracted/res" "$WORK/module/" 2>/dev/null || true
  cp "$WORK/dex"/classes*.dex "$WORK/module/dex/"
  (cd "$WORK/module" && zip -q -r "$WORK/base.zip" .)
  java -jar bundletool.jar build-bundle --modules="$WORK/base.zip" --output=out/SabkaSplit-unsigned.aab
  jarsigner -keystore "$ANDROID_DIR/signing/travel-khata-release.keystore" \
    -storepass "$PW" -keypass "$PW" \
    -signedjar out/SabkaSplit.aab out/SabkaSplit-unsigned.aab travelkhata
  rm -f out/SabkaSplit-unsigned.aab
  echo "AAB done"
else
  echo "bundletool.jar missing — AAB skipped"
fi
ls -lh out/
