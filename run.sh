#!/usr/bin/env bash
# My AI — FastAPI + Next.js + macOS 앱 동시 개발/실행 스크립트 (추가 AI 모델 다운로드 없음)
#   사용법:
#     bash run.sh         (웹 개발 모드: FastAPI --reload + Next.js Turbopack HMR, 브라우저 자동 열기)
#     bash run.sh app     (웹 + 맥 앱 동시 개발 모드: 브라우저 + macOS 네이티브 My AI.app 함께 실행)
#     bash run.sh prod    (Next.js 프로덕션 빌드 후 실행)
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$(pwd)"

MODE="${1:-dev}"
BACKEND_PORT="${BACKEND_PORT:-8000}"
FRONTEND_PORT="${FRONTEND_PORT:-3000}"

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

ollama_up() { curl -fs "${OLLAMA_BASE_URL:-http://127.0.0.1:11434}/api/version" >/dev/null 2>&1; }

echo "[1/3] 로컬 Ollama 확인 (추가 모델 다운로드 없음)"
if ! command -v ollama >/dev/null 2>&1; then
  echo "[오류] Ollama가 설치되어 있지 않습니다."
  exit 1
fi
if ! ollama_up; then
  echo "      Ollama가 꺼져 있어 실행합니다..."
  if [ -d /Applications/Ollama.app ]; then open -a Ollama
  else nohup ollama serve >/tmp/my-ai-ollama.log 2>&1 & fi
  for _ in $(seq 1 40); do ollama_up && break; sleep 1; done
fi
ollama_up || { echo "[오류] Ollama가 응답하지 않습니다."; exit 1; }
echo "      설치된 모델:"
ollama list | sed 's/^/        /'

echo "[2/3] 환경 확인 (.venv / frontend/node_modules)"
if [ ! -x "$ROOT/.venv/bin/uvicorn" ]; then
  UV=$(command -v uv || echo "$HOME/.local/bin/uv")
  "$UV" venv --python 3.12 "$ROOT/.venv"
  "$UV" pip install --python "$ROOT/.venv/bin/python" -e "$ROOT/backend"
fi
if [ ! -d "$ROOT/frontend/node_modules" ]; then
  (cd "$ROOT/frontend" && npm install)
fi

if [ "$MODE" = "app" ] && [ ! -d "$ROOT/macos/My AI.app" ]; then
  echo "      macOS 앱 번들이 없어 먼저 빌드합니다..."
  bash "$ROOT/macos/build.sh"
fi

echo "[3/3] 서버 시작 (${MODE} 모드)"
echo "      백엔드 (FastAPI): http://127.0.0.1:${BACKEND_PORT}"
echo "      프론트 (Next.js): http://localhost:${FRONTEND_PORT}"
if [ "$MODE" = "app" ]; then
  echo "      맥 앱 (macOS):   ${ROOT}/macos/My AI.app (웹과 실시간 HMR 동시 반영)"
fi
echo "      중지: Ctrl+C"
echo

# Start FastAPI backend (reuse if already listening)
BACK_PID=""
if curl -fs "http://127.0.0.1:${BACKEND_PORT}/api/health" >/dev/null 2>&1; then
  echo "      [백엔드] 포트 ${BACKEND_PORT} 이미 실행 중 — 기존 서버 재사용"
else
  PYTHONPATH="$ROOT/backend" "$ROOT/.venv/bin/uvicorn" app.main:app \
    --host 127.0.0.1 --port "$BACKEND_PORT" --reload --reload-dir "$ROOT/backend" &
  BACK_PID=$!
fi

cleanup() {
  echo
  echo "서버를 종료합니다..."
  [ -n "${BACK_PID:-}" ] && kill "$BACK_PID" 2>/dev/null || true
  [ -n "${FRONT_PID:-}" ] && kill "$FRONT_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

for _ in $(seq 1 30); do
  curl -fs "http://127.0.0.1:${BACKEND_PORT}/api/health" >/dev/null 2>&1 && break
  sleep 0.5
done

# Open browser or Mac app shortly after Next.js starts
(
  for _ in $(seq 1 40); do
    curl -fs "http://127.0.0.1:${FRONTEND_PORT}" >/dev/null 2>&1 && break
    sleep 0.7
  done
  if [ "$MODE" = "app" ] && [ -d "$ROOT/macos/My AI.app" ]; then
    open "$ROOT/macos/My AI.app"
  elif command -v open >/dev/null 2>&1; then
    open "http://localhost:${FRONTEND_PORT}"
  fi
) &

FRONT_PID=""
if curl -fs "http://127.0.0.1:${FRONTEND_PORT}" >/dev/null 2>&1; then
  echo "      [프론트] 포트 ${FRONTEND_PORT} 이미 실행 중 — 기존 서버 재사용"
  [ -n "${BACK_PID:-}" ] && wait "$BACK_PID" || sleep 2
else
  cd "$ROOT/frontend"
  if [ "$MODE" = "prod" ]; then
    NEXT_TELEMETRY_DISABLED=1 npm run build
    NEXT_TELEMETRY_DISABLED=1 npm run start -- -p "$FRONTEND_PORT" &
  else
    NEXT_TELEMETRY_DISABLED=1 npm run dev -- -p "$FRONTEND_PORT" &
  fi
  FRONT_PID=$!
  wait $FRONT_PID ${BACK_PID:+$BACK_PID}
fi
