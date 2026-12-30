#!/usr/bin/env bash
# Build the Android WebView wrapper from this repository.
# Requirements: JDK (javac/java), Android SDK build-tools + platform jar, Python 3.
# Signing is optional. To sign, set APK_KEYSTORE, APK_KEY_ALIAS and the password
# variables; never commit a keystore or its passwords.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ANDROID_HOME="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/opt/android-sdk}}"
if [[ -z "${ANDROID_BUILD_TOOLS:-}" ]]; then
  ANDROID_BUILD_TOOLS="$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)"
fi
PLATFORM_JAR="${ANDROID_PLATFORM_JAR:-$ANDROID_HOME/platforms/android-35/android.jar}"
# Prefer tools already available on PATH (some SDK build-tools binaries are
# platform-specific); otherwise fall back to the SDK's build-tools directory.
pick_tool() {
  local name="$1" fallback="$2" found
  found="$(command -v "$name" 2>/dev/null || true)"
  if [[ -n "$found" && -x "$found" ]]; then printf '%s\n' "$found"; else printf '%s\n' "$fallback"; fi
}
AAPT2="${AAPT2:-$ANDROID_BUILD_TOOLS/aapt2}"
# aapt2 link can need an older platform's resource table (e.g. 34); override
# with AAPT_PLATFORM_JAR if the installed aapt2 rejects android-35/android.jar.
AAPT_PLATFORM_JAR="${AAPT_PLATFORM_JAR:-$ANDROID_HOME/platforms/android-34/android.jar}"
if [[ ! -f "$AAPT_PLATFORM_JAR" ]]; then AAPT_PLATFORM_JAR="$PLATFORM_JAR"; fi
D8_JAR="${D8_JAR:-$ANDROID_BUILD_TOOLS/lib/d8.jar}"
ZIPALIGN="${ZIPALIGN:-$(pick_tool zipalign "$ANDROID_BUILD_TOOLS/zipalign")}"
APKSIGNER="${APKSIGNER:-$(pick_tool apksigner "$ANDROID_BUILD_TOOLS/apksigner")}"
OUT_DIR="${OUT_DIR:-$ROOT/build}"
BUILD="$OUT_DIR/android"
VERSION="$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' "$ROOT/android/AndroidManifest.xml" | head -1)"
UNSIGNED="$BUILD/列车贪吃派对-本地版-${VERSION:-dev}-unsigned.apk"
ALIGNED="$BUILD/列车贪吃派对-本地版-${VERSION:-dev}-aligned.apk"

for tool in "$AAPT2" "$AAPT_PLATFORM_JAR" "$PLATFORM_JAR" "$D8_JAR" "$ZIPALIGN" "$APKSIGNER" javac java python3; do
  if [[ "$tool" == /* ]]; then
    [[ -f "$tool" ]] || { echo "missing build tool: $tool" >&2; exit 1; }
  else
    command -v "$tool" >/dev/null || { echo "missing command: $tool" >&2; exit 1; }
  fi
done

rm -rf "$BUILD"
mkdir -p "$BUILD/assets" "$BUILD/classes" "$BUILD/dex"
for f in index.html style.css app.js data.js engine.js THIRD_PARTY_NOTICES.txt; do
  cp "$ROOT/$f" "$BUILD/assets/$f"
done
cp -a "$ROOT/assets" "$BUILD/assets/assets"

"$AAPT2" compile --dir "$ROOT/android/res" -o "$BUILD/res.zip"
"$AAPT2" link -I "$AAPT_PLATFORM_JAR" --manifest "$ROOT/android/AndroidManifest.xml" -R "$BUILD/res.zip" \
  --auto-add-overlay -A "$BUILD/assets" --min-sdk-version 26 --target-sdk-version 35 \
  -o "$BUILD/app-unsigned.apk"
javac -source 8 -target 8 -classpath "$PLATFORM_JAR" -d "$BUILD/classes" \
  "$ROOT/android/src/com/dsh/trainparty/MainActivity.java"
java -cp "$D8_JAR" com.android.tools.r8.D8 --lib "$PLATFORM_JAR" --min-api 26 \
  --output "$BUILD/dex" "$BUILD"/classes/com/dsh/trainparty/*.class
python3 - "$BUILD/app-unsigned.apk" "$BUILD/dex/classes.dex" <<'PY'
import sys, zipfile
apk, dex = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(apk, 'a', compression=zipfile.ZIP_DEFLATED) as z:
    z.write(dex, 'classes.dex')
PY
"$ZIPALIGN" -f -p 4 "$BUILD/app-unsigned.apk" "$ALIGNED"

if [[ -n "${APK_KEYSTORE:-}" ]]; then
  : "${APK_KEY_ALIAS:?set APK_KEY_ALIAS to the signing key alias}"
  : "${APK_KEYSTORE_PASS:?set APK_KEYSTORE_PASS}"
  : "${APK_KEY_PASS:?set APK_KEY_PASS}"
  OUT="$BUILD/列车贪吃派对-本地版-${VERSION:-dev}.apk"
  "$APKSIGNER" sign --ks "$APK_KEYSTORE" --ks-key-alias "$APK_KEY_ALIAS" \
    --ks-pass "pass:$APK_KEYSTORE_PASS" --key-pass "pass:$APK_KEY_PASS" \
    --v1-signing-enabled false --v2-signing-enabled true --v3-signing-enabled true \
    --v4-signing-enabled false --out "$OUT" "$ALIGNED"
  echo "Signed APK: $OUT"
else
  echo "Unsigned APK: $ALIGNED"
  echo "Set APK_KEYSTORE / APK_KEY_ALIAS / APK_KEYSTORE_PASS / APK_KEY_PASS to sign."
fi
