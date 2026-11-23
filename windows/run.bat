@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0.."
set "ROOT=%CD%"

set "MODE=%~1"
if "%MODE%"=="" set "MODE=app"
set "BACKEND_PORT=8000"
set "FRONTEND_PORT=3000"

echo [1/4] 로컬 Ollama 확인 (추가 모델 다운로드 없음)
where ollama >nul 2>&1
if errorlevel 1 (
  echo [오류] Ollama가 설치되어 있지 않습니다. https://ollama.com/download 에서 설치해 주세요.
  pause
  exit /b 1
)
curl -fs http://127.0.0.1:11434/api/version >nul 2>&1
if errorlevel 1 (
  echo       Ollama를 시작합니다...
  start "" /b ollama serve >"%TEMP%\myai-ollama.log" 2>&1
  timeout /t 3 /nobreak >nul
)

echo [2/4] Python 가상환경 확인 (.venv-win)
if not exist "%ROOT%\.venv-win\Scripts\uvicorn.exe" (
  where uv >nul 2>&1
  if not errorlevel 1 (
    uv venv --python 3.12 "%ROOT%\.venv-win"
    uv pip install --python "%ROOT%\.venv-win\Scripts\python.exe" -e "%ROOT%\backend"
  ) else (
    python -m venv "%ROOT%\.venv-win"
    "%ROOT%\.venv-win\Scripts\pip.exe" install -e "%ROOT%\backend"
  )
)

echo [3/4] Next.js 패키지 확인 (frontend\node_modules)
if not exist "%ROOT%\frontend\node_modules" (
  pushd "%ROOT%\frontend"
  call npm install
  popd
)

echo [4/4] 서버 및 클라이언트 시작 (%MODE% 모드)
echo       백엔드: http://127.0.0.1:%BACKEND_PORT%
echo       프론트: http://localhost:%FRONTEND_PORT%
echo.

set "PYTHONPATH=%ROOT%\backend"
curl -fs http://127.0.0.1:%BACKEND_PORT%/api/health >nul 2>&1
if errorlevel 1 (
  start "My AI Backend" /min "%ROOT%\.venv-win\Scripts\uvicorn.exe" app.main:app --host 127.0.0.1 --port %BACKEND_PORT% --reload --reload-dir "%ROOT%\backend"
)

curl -fs http://127.0.0.1:%FRONTEND_PORT% >nul 2>&1
if errorlevel 1 (
  pushd "%ROOT%\frontend"
  set "NEXT_TELEMETRY_DISABLED=1"
  start "My AI Frontend" /min cmd /c "npm run dev -- -p %FRONTEND_PORT%"
  popd
)

timeout /t 4 /nobreak >nul

if /i "%MODE%"=="app" (
  if exist "%ROOT%\windows\MyAI.exe" (
    start "" "%ROOT%\windows\MyAI.exe"
  ) else (
    start "" "http://localhost:%FRONTEND_PORT%"
  )
) else (
  start "" "http://localhost:%FRONTEND_PORT%"
)

echo 실행 완료! 종료하려면 windows\stop.bat 를 실행하세요.
endlocal
