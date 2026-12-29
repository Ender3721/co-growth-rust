#!/bin/bash
set -euo pipefail
iconset="$DERIVED_FILE_DIR/CoGrowth.iconset"
resources="$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH"
mkdir -p "$resources"
xcrun --sdk macosx swift "$SRCROOT/package-macos-icon.swift" \
  "$SRCROOT/../../web/src/assets/co-growth-logo.png" "$iconset"
/usr/bin/iconutil -c icns "$iconset" -o "$resources/CoGrowth.icns"
