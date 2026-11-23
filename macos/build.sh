#!/usr/bin/env bash
# Native macOS App (My AI.app) 빌드 스크립트 — 추가 SDK/Electron 다운로드 없음
set -euo pipefail
cd "$(dirname "$0")"
MACOS_DIR="$(pwd)"
PROJECT_ROOT="$(cd .. && pwd)"

APP_NAME="My AI"
APP_BUNDLE="${MACOS_DIR}/${APP_NAME}.app"
CONTENTS="${APP_BUNDLE}/Contents"
MACOS_BIN_DIR="${CONTENTS}/MacOS"
RESOURCES_DIR="${CONTENTS}/Resources"

echo "[1/4] 앱 번들 디렉터리 준비: ${APP_BUNDLE}"
rm -rf "$APP_BUNDLE"
mkdir -p "$MACOS_BIN_DIR" "$RESOURCES_DIR"

echo "[2/4] 앱 아이콘(AppIcon.icns) 생성"
PY="${PROJECT_ROOT}/.venv/bin/python"
if [ -x "$PY" ]; then
  "$PY" "${MACOS_DIR}/make_icon.py" "${RESOURCES_DIR}/AppIcon.icns"
fi

echo "[3/4] Swift 네이티브 바이너리 컴파일 (Apple Silicon arm64)"
swiftc \
  -O \
  -swift-version 5 \
  -framework AppKit \
  -framework WebKit \
  -framework Foundation \
  "${MACOS_DIR}/Sources/main.swift" \
  -o "${MACOS_BIN_DIR}/MyAI"

cat > "${CONTENTS}/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>ko</string>
  <key>CFBundleDisplayName</key>
  <string>My AI</string>
  <key>CFBundleExecutable</key>
  <string>MyAI</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleIdentifier</key>
  <string>local.jindo.myai</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>My AI</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0.0</string>
  <key>CFBundleVersion</key>
  <string>1</string>
  <key>LSMinimumSystemVersion</key>
  <string>13.3</string>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>MyAIProjectRoot</key>
  <string>${PROJECT_ROOT}</string>
  <key>NSAppTransportSecurity</key>
  <dict>
    <key>NSAllowsLocalNetworking</key>
    <true/>
  </dict>
  <key>CFBundleURLTypes</key>
  <array>
    <dict>
      <key>CFBundleURLName</key>
      <string>local.jindo.myai.url</string>
      <key>CFBundleURLSchemes</key>
      <array>
        <string>myai</string>
      </array>
    </dict>
  </array>
</dict>
</plist>
PLIST

echo "[4/4] 로컬 코드 서명 (Ad-hoc)"
codesign --force --deep --sign - "$APP_BUNDLE" >/dev/null 2>&1 || true

echo "완료: ${APP_BUNDLE}"
echo "실행: open \"${APP_BUNDLE}\""
