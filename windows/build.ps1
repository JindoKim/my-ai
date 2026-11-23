# Windows PowerShell 네이티브 빌드 스크립트 (MyAI.exe)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
$ProjectRoot = Split-Path -Parent $PSScriptRoot

$Py = Join-Path $ProjectRoot ".venv-win\Scripts\python.exe"
if (-not (Test-Path $Py)) { $Py = Join-Path $ProjectRoot ".venv\Scripts\python.exe" }
if (Test-Path $Py) {
    & $Py (Join-Path $PSScriptRoot "make_icon.py") (Join-Path $PSScriptRoot "app.ico")
}

go mod tidy
if (Test-Path (Join-Path $PSScriptRoot "app.ico")) {
    go run github.com/akavel/rsrc@latest -arch amd64 -ico app.ico -o rsrc_windows_amd64.syso
}

$env:CGO_ENABLED = "0"
$env:GOOS = "windows"
$env:GOARCH = "amd64"
go build -trimpath -ldflags "-s -w -H=windowsgui" -o MyAI.exe .
Write-Host "빌드 완료: $PSScriptRoot\MyAI.exe"
