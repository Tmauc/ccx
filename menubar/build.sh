#!/bin/bash
# Compile CCXBar and package it as a menu bar .app bundle.
# Usage: ./build.sh [output-dir]   (default: current dir)
set -euo pipefail
cd "$(dirname "$0")"

OUT="${1:-.}"
APP="$OUT/CCXBar.app"
BIN="$APP/Contents/MacOS/CCXBar"
CCX_BIN="$(command -v ccx || echo ccx)"

echo "› Compiling… (ccx at: $CCX_BIN)"
mkdir -p "$APP/Contents/MacOS"

# Bake the resolved ccx path into the binary so the GUI app (minimal PATH) can
# always find it.
TMP="$(mktemp -t CCXBar).swift"
sed "s#@@CCX_BIN@@#${CCX_BIN}#g" CCXBar.swift > "$TMP"
swiftc -O -swift-version 5 "$TMP" -o "$BIN"
rm -f "$TMP"

echo "› Bundling…"
cp Info.plist "$APP/Contents/Info.plist"
mkdir -p "$APP/Contents/Resources"
cp AppIcon.icns "$APP/Contents/Resources/AppIcon.icns"

# Ad-hoc code signature so macOS is happy launching it locally.
codesign --force --deep --sign - "$APP" 2>/dev/null || true

echo "✓ Built $APP"
echo "  Launch with:  open $APP"
