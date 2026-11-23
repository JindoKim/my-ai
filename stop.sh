#!/usr/bin/env bash
# 실행 중인 My AI 백엔드(8000)·프론트엔드(3000) 프로세스 정리
set -euo pipefail
for port in 8000 3000; do
  pids=$(lsof -ti "tcp:${port}" 2>/dev/null || true)
  if [ -n "$pids" ]; then
    echo "포트 ${port} 종료: ${pids}"
    kill $pids 2>/dev/null || true
  fi
done
echo "완료"
