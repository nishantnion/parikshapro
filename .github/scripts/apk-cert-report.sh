#!/usr/bin/env bash
# Prints the certificate an APK was really signed with, next to what
# frontend/public/.well-known/assetlinks.json promises, so a mismatch is visible
# without a device. Also says whether the APK is debuggable (a release build
# must not be: a debuggable app lets anyone with USB attach to the WebView).
# Reports only; it never fails the build. Usage: apk-cert-report.sh <apk>
set -u
APK="${1:?usage: apk-cert-report.sh <apk>}"
OUT="${GITHUB_STEP_SUMMARY:-/dev/stdout}"
LINKS="$(dirname "$0")/../../frontend/public/.well-known/assetlinks.json"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"

tool() { ls "$SDK"/build-tools/*/"$1" 2>/dev/null | sort -V | tail -1; }

FP=""
APKSIGNER="$(tool apksigner)"
if [ -n "$APKSIGNER" ]; then
  FP="$("$APKSIGNER" verify --print-certs "$APK" 2>/dev/null | sed -n 's/^Signer #1 certificate SHA-256 digest: //p' | head -1)"
fi
if [ -z "$FP" ]; then
  FP="$(keytool -printcert -jarfile "$APK" 2>/dev/null | sed -n 's/^ *SHA256: //p' | head -1 | tr -d ':' | tr 'A-F' 'a-f')"
fi
COLON="$(printf '%s' "$FP" | tr 'a-f' 'A-F' | sed 's/://g; s/../&:/g; s/:$//')"

DEBUGGABLE="unknown"
AAPT2="$(tool aapt2)"
if [ -n "$AAPT2" ]; then
  if "$AAPT2" dump badging "$APK" 2>/dev/null | grep -q "application-debuggable"; then DEBUGGABLE="yes"; else DEBUGGABLE="no"; fi
fi

{
  echo "### APK signing certificate"
  echo
  echo "SHA-256: \`${COLON:-unknown}\`"
  echo
  echo "Debuggable: ${DEBUGGABLE}"
  echo
  if [ -n "$COLON" ] && grep -qi "$COLON" "$LINKS"; then
    echo "Matches assetlinks.json, so App Links can verify."
  else
    echo "Does NOT match assetlinks.json, so App Links will not verify for this APK (a debug or unsigned build, or the wrong key)."
  fi
} | tee -a "$OUT"
