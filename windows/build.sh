#!/usr/bin/env bash
# Windows x64 네이티브 앱 (MyAI.exe) 크로스 컴파일 스크립트 (macOS / Linux / Windows Git Bash 공용)
set -euo pipefail
cd "$(dirname "$0")"
WIN_DIR="$(pwd)"
PROJECT_ROOT="$(cd .. && pwd)"

if ! command -v go >/dev/null 2>&1; then
  echo "[오류] Go가 설치되어 있지 않습니다. Mac에서는 'brew install go' 로 설치하세요."
  exit 1
fi

echo "[1/4] Windows 아이콘(app.ico) 생성"
PY="${PROJECT_ROOT}/.venv/bin/python"
if [ -x "$PY" ]; then
  "$PY" "${WIN_DIR}/make_icon.py" "${WIN_DIR}/app.ico"
fi

echo "[2/4] Go 모듈 정리 (go mod tidy)"
go mod tidy

echo "[3/4] PE 리소스(아이콘) 임베드 (.syso)"
if [ -f "${WIN_DIR}/app.ico" ]; then
  go run github.com/akavel/rsrc@latest -arch amd64 -ico "${WIN_DIR}/app.ico" -o "${WIN_DIR}/rsrc_windows_amd64.syso"
fi

echo "[4/4] Windows x64 GUI 실행 파일 빌드 (MyAI.exe)"
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 \
  go build -trimpath -ldflags "-s -w -H=windowsgui" -o "${WIN_DIR}/MyAI.exe" .

echo "완료: ${WIN_DIR}/MyAI.exe"
ls -lh "${WIN_DIR}/MyAI.exe"
