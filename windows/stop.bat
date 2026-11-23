@echo off
chcp 65001 >nul
echo My AI 프로세스(포트 8000 / 3000)를 종료합니다...
for %%P in (8000 3000) do (
  for /f "tokens=5" %%A in ('netstat -ano ^| findstr :%%P ^| findstr LISTENING') do (
    taskkill /F /PID %%A >nul 2>&1
  )
)
taskkill /F /IM MyAI.exe >nul 2>&1
echo 완료되었습니다.
