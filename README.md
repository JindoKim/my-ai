# My AI (FastAPI + Next.js + macOS / Windows 네이티브 앱)

Open WebUI 없이 완전한 커스터마이징이 가능하도록 구축한 **FastAPI + Next.js** 기반 로컬 AI 채팅 및 개인 툴 워크스페이스입니다.
단일 Next.js 프론트엔드 코드베이스로 **웹 브라우저**, **macOS 네이티브 앱(`My AI.app`)**, **Windows 네이티브 앱(`MyAI.exe`)**을 동시에 개발·실행할 수 있으며, 이미 설치된 로컬 **Ollama 모델(`gemma4:e4b-mlx` / `gemma4:e4b` 등)**과 **FLUX.2 Klein 4B (`mflux`, Apple Silicon)**를 추가 다운로드 없이 그대로 연결해 사용합니다.

## 실행 방법

### macOS
| 방식 | 명령 / 실행 | 설명 |
|---|---|---|
| **웹 + 맥 앱 동시 개발** | `bash run.sh app` (또는 `run-app.command`) | FastAPI(`--reload`) + Next.js(Turbopack HMR) + `My AI.app` 동시 실행 |
| **맥 앱 단독 실행** | `macos/My AI.app` 더블클릭 | 서버가 꺼져 있으면 자동 실행, 이미 켜져 있으면 기존 개발 서버에 즉시 연결 |
| **웹 브라우저 모드** | `bash run.sh` (또는 `run.command`) | `http://localhost:3000`에서 실행 (`bash run.sh prod`로 프로덕션 빌드) |
| **맥 앱 빌드** | `bash macos/build.sh` | Swift 네이티브 앱 번들(`macos/My AI.app`, ~516KB) 빌드 |
| **종료** | `bash stop.sh` | 8000 / 3000 포트 정리 |

### Windows (x64)
| 방식 | 명령 / 실행 | 설명 |
|---|---|---|
| **원클릭 실행 (권장)** | `windows\run.bat` 더블클릭 | 첫 실행 시 `.venv-win` + `node_modules` 자동 설치 후 서버 및 `MyAI.exe` 실행 (추가 AI 모델 다운로드 없음) |
| **웹 브라우저만 실행** | `windows\run.bat web` | 백엔드·프론트 서버 실행 후 기본 브라우저 열기 |
| **앱 단독 실행** | `windows\MyAI.exe` 더블클릭 | Edge WebView2 네이티브 창으로 실행 (기존 서버가 있으면 즉시 연결, 없으면 자동 시작) |
| **Windows exe 빌드** | `windows\build.ps1` (Windows) / `bash windows/build.sh` (Mac/Linux 크로스 컴파일) | Go + Edge WebView2 네이티브 `windows\MyAI.exe` 빌드 |
| **종료** | `windows\stop.bat` | 백엔드·프론트·`MyAI.exe` 종료 |

> 처음 클론한 PC에서는 `.env.example`을 `.env`로 복사해 로컬 Ollama 모델명(`DEFAULT_MODEL`) 등을 환경에 맞게 지정하세요.

## 주요 기능

- **각 채팅 고유 링크 (`/c/<chatId>`)**:
  - 모든 대화에 고유 URL(`http://localhost:3000/c/<id>`, 딥링크 `myai://c/<id>`)이 부여되어 새로고침·북마크·뒤로/앞으로 이동이 유지되며, 상단 헤더·사이드바에서 원클릭 복사할 수 있습니다.
- **웹 · macOS · Windows 동시 개발 구조**:
  - **공용 프론트엔드**: `frontend/` (Next.js 15 + TypeScript + Tailwind CSS)
  - **macOS 셸**: `macos/` (Swift + AppKit + WKWebView, ~516KB, 메뉴바·트레이·단축키·드래그/줌 지원)
  - **Windows 셸**: `windows/` (Go + Edge WebView2, `MyAI.exe`, Edge 앱모드 자동 폴백, GitHub Actions CI 빌드 포함)
- **네이티브 Ollama 에이전트 스트리밍 & Claude 스타일 프로세스 UI**:
  - 추론(Thinking)·도구 실행·진행률을 상단 1줄 요약으로 접어 두고 클릭 시 상세 내역을 펼칩니다.
  - 한국어 문장부호+조사 결합(`**텍스트(예시)**에`)까지 정확히 렌더링하는 CJK 마크다운 엔진 내장.
- **내장 도구 21개 + 나만의 커스텀 툴 플러그인**:
  - 멀티 엔진 웹 검색(Yahoo/Bing/Startpage/Google News RSS/Wikipedia 보강) · 웹페이지 읽기
  - 유틸리티(현재 시각·계산기·날짜 계산) · 정보 조회(Open-Meteo 날씨·위키백과·ECB 환율)
  - 문서 생성(**PDF**, **PPTX**, **DOCX**, **XLSX**, 완료 후 원자적 저장 및 다운로드 카드 표시) · 이미지 생성(FLUX.2 Klein 4B)
  - 개인 메모 · 월간 캘린더(할 일·일정·할인/행사·알림) · 장기 메모리 · `backend/app/tools/custom/` 드롭인 커스텀 툴

## 폴더 구조

```
my_ai/
├── .env.example            # 로컬 설정 템플릿 (.env 로 복사해 사용)
├── run.sh / run.command    # macOS 웹 실행 스크립트
├── run-app.command         # macOS 웹+앱 동시 개발 실행기
├── backend/                # FastAPI 백엔드 + SQLite + @tool 플러그인 레지스트리
├── frontend/               # Next.js 15 (웹·macOS·Windows 공용 프론트엔드)
├── macos/                  # macOS 네이티브 Swift 앱 (My AI.app)
├── windows/                # Windows 네이티브 Go + WebView2 앱 (MyAI.exe, run.bat)
└── .github/workflows/      # Windows MyAI.exe 자동 빌드 워크플로
```
