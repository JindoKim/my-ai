//go:build windows

package main

import (
	"bufio"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/jchv/go-webview2"
)

type AppConfig struct {
	ProjectRoot      string
	FrontendURL      string
	BackendHealthURL string
	OllamaVersionURL string
	BackendPort      string
	FrontendPort     string
	InitialPath      string
}

func loadDotEnv(path string) map[string]string {
	m := map[string]string{}
	f, err := os.Open(path)
	if err != nil {
		return m
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if idx := strings.IndexByte(line, '='); idx > 0 {
			k := strings.TrimSpace(line[:idx])
			v := strings.Trim(strings.TrimSpace(line[idx+1:]), `"'`)
			m[k] = v
		}
	}
	return m
}

func findProjectRoot() string {
	if envRoot := os.Getenv("MYAI_PROJECT_ROOT"); envRoot != "" {
		return envRoot
	}
	exe, err := os.Executable()
	if err == nil {
		dir := filepath.Dir(exe)
		for _, cand := range []string{dir, filepath.Dir(dir)} {
			if _, err := os.Stat(filepath.Join(cand, "backend", "app", "main.py")); err == nil {
				return cand
			}
		}
	}
	if wd, err := os.Getwd(); err == nil {
		if _, err := os.Stat(filepath.Join(wd, "backend", "app", "main.py")); err == nil {
			return wd
		}
		parent := filepath.Dir(wd)
		if _, err := os.Stat(filepath.Join(parent, "backend", "app", "main.py")); err == nil {
			return parent
		}
		return wd
	}
	return "."
}

func parseInitialPath(args []string) string {
	for _, a := range args[1:] {
		if strings.HasPrefix(strings.ToLower(a), "myai://") {
			if u, err := url.Parse(a); err == nil {
				if u.Host != "" {
					return "/" + u.Host + u.Path
				}
				if u.Path != "" {
					return u.Path
				}
			}
		} else if strings.HasPrefix(a, "/") {
			return a
		}
	}
	return "/"
}

func loadConfig() AppConfig {
	root := findProjectRoot()
	dotenv := loadDotEnv(filepath.Join(root, ".env"))
	get := func(key, fallback string) string {
		if v := os.Getenv(key); v != "" {
			return v
		}
		if v := dotenv[key]; v != "" {
			return v
		}
		return fallback
	}

	bPort := get("BACKEND_PORT", "8000")
	fPort := get("FRONTEND_PORT", "3000")
	ollamaBase := strings.TrimRight(get("OLLAMA_BASE_URL", "http://127.0.0.1:11434"), "/")

	return AppConfig{
		ProjectRoot:      root,
		FrontendURL:      get("MYAI_APP_URL", "http://localhost:"+fPort),
		BackendHealthURL: get("MYAI_API_URL", "http://127.0.0.1:"+bPort) + "/api/health",
		OllamaVersionURL: ollamaBase + "/api/version",
		BackendPort:      bPort,
		FrontendPort:     fPort,
		InitialPath:      parseInitialPath(os.Args),
	}
}

type ServerManager struct {
	cfg             AppConfig
	spawnedBackend  *exec.Cmd
	spawnedFrontend *exec.Cmd
}

func isReachable(rawURL string, timeout time.Duration) bool {
	client := &http.Client{Timeout: timeout}
	resp, err := client.Get(rawURL)
	if err != nil {
		return false
	}
	resp.Body.Close()
	return resp.StatusCode >= 200 && resp.StatusCode < 500
}

func hideWindow(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: 0x08000000, // CREATE_NO_WINDOW
	}
}

func openTempLog(name string) *os.File {
	p := filepath.Join(os.TempDir(), name)
	f, err := os.Create(p)
	if err != nil {
		return nil
	}
	return f
}

func (s *ServerManager) EnsureRunning() (bool, string) {
	frontUp := isReachable(s.cfg.FrontendURL, 1200*time.Millisecond)
	backUp := isReachable(s.cfg.BackendHealthURL, 1200*time.Millisecond)
	if frontUp && backUp {
		return true, ""
	}

	// 1) Start Ollama if installed and not running (never triggers model downloads)
	if !isReachable(s.cfg.OllamaVersionURL, 1000*time.Millisecond) {
		if ollamaBin, err := exec.LookPath("ollama"); err == nil {
			cmd := exec.Command(ollamaBin, "serve")
			hideWindow(cmd)
			_ = cmd.Start()
			for i := 0; i < 15; i++ {
				if isReachable(s.cfg.OllamaVersionURL, 800*time.Millisecond) {
					break
				}
				time.Sleep(500 * time.Millisecond)
			}
		}
	}

	// 2) Start FastAPI backend if not running
	if !backUp {
		s.startBackend()
		for i := 0; i < 40; i++ {
			if isReachable(s.cfg.BackendHealthURL, 800*time.Millisecond) {
				break
			}
			time.Sleep(350 * time.Millisecond)
		}
	}

	// 3) Start Next.js frontend if not running
	if !frontUp {
		s.startFrontend()
		for i := 0; i < 60; i++ {
			if isReachable(s.cfg.FrontendURL, 800*time.Millisecond) {
				break
			}
			time.Sleep(400 * time.Millisecond)
		}
	}

	if isReachable(s.cfg.FrontendURL, 1500*time.Millisecond) {
		return true, ""
	}
	return false, fmt.Sprintf(
		"로컬 서버(%s)에 연결할 수 없습니다.\n먼저 프로젝트 폴더에서 windows\\run.bat 를 한 번 실행해 Python/Node 환경을 설치해 주세요.",
		s.cfg.FrontendURL,
	)
}

func (s *ServerManager) startBackend() {
	var uvicorn string
	for _, rel := range []string{
		filepath.Join(".venv-win", "Scripts", "uvicorn.exe"),
		filepath.Join(".venv", "Scripts", "uvicorn.exe"),
	} {
		cand := filepath.Join(s.cfg.ProjectRoot, rel)
		if _, err := os.Stat(cand); err == nil {
			uvicorn = cand
			break
		}
	}
	if uvicorn == "" {
		return
	}

	cmd := exec.Command(
		uvicorn,
		"app.main:app",
		"--host", "127.0.0.1",
		"--port", s.cfg.BackendPort,
	)
	cmd.Dir = s.cfg.ProjectRoot
	cmd.Env = append(os.Environ(), "PYTHONPATH="+filepath.Join(s.cfg.ProjectRoot, "backend"))
	hideWindow(cmd)
	if logF := openTempLog("myai-win-backend.log"); logF != nil {
		cmd.Stdout = logF
		cmd.Stderr = logF
	}
	if err := cmd.Start(); err == nil {
		s.spawnedBackend = cmd
	}
}

func (s *ServerManager) startFrontend() {
	nodeBin, err := exec.LookPath("node")
	if err != nil {
		return
	}
	frontDir := filepath.Join(s.cfg.ProjectRoot, "frontend")
	nextBin := filepath.Join(frontDir, "node_modules", "next", "dist", "bin", "next")
	if _, err := os.Stat(nextBin); err != nil {
		return
	}

	forceDev := os.Getenv("MYAI_DEV") == "1"
	_, buildErr := os.Stat(filepath.Join(frontDir, ".next", "BUILD_ID"))
	var args []string
	if !forceDev && buildErr == nil {
		args = []string{nextBin, "start", "-p", s.cfg.FrontendPort}
	} else {
		args = []string{nextBin, "dev", "--turbopack", "-p", s.cfg.FrontendPort}
	}

	cmd := exec.Command(nodeBin, args...)
	cmd.Dir = frontDir
	cmd.Env = append(os.Environ(), "NEXT_TELEMETRY_DISABLED=1")
	hideWindow(cmd)
	if logF := openTempLog("myai-win-frontend.log"); logF != nil {
		cmd.Stdout = logF
		cmd.Stderr = logF
	}
	if err := cmd.Start(); err == nil {
		s.spawnedFrontend = cmd
	}
}

func killTree(cmd *exec.Cmd) {
	if cmd == nil || cmd.Process == nil {
		return
	}
	tk := exec.Command("taskkill", "/F", "/T", "/PID", fmt.Sprintf("%d", cmd.Process.Pid))
	hideWindow(tk)
	_ = tk.Run()
}

func (s *ServerManager) StopSpawned() {
	killTree(s.spawnedFrontend)
	killTree(s.spawnedBackend)
	s.spawnedFrontend = nil
	s.spawnedBackend = nil
}

func openExternalURL(raw string) {
	if !strings.HasPrefix(raw, "http://") && !strings.HasPrefix(raw, "https://") {
		return
	}
	cmd := exec.Command("rundll32", "url.dll,FileProtocolHandler", raw)
	hideWindow(cmd)
	_ = cmd.Start()
}

func launchEdgeAppFallback(targetURL string) bool {
	candidates := []string{
		filepath.Join(os.Getenv("ProgramFiles(x86)"), "Microsoft", "Edge", "Application", "msedge.exe"),
		filepath.Join(os.Getenv("ProgramFiles"), "Microsoft", "Edge", "Application", "msedge.exe"),
	}
	for _, p := range candidates {
		if _, err := os.Stat(p); err == nil {
			cmd := exec.Command(p, "--app="+targetURL)
			if cmd.Start() == nil {
				_ = cmd.Wait()
				return true
			}
		}
	}
	openExternalURL(targetURL)
	return false
}

func buildSplashHTML() string {
	return `<!doctype html><html lang="ko"><meta charset="utf-8">
<body style="font-family:'Malgun Gothic','Segoe UI',sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f8fafd;color:#1f1f1f;text-align:center;">
  <div>
    <div style="width:42px;height:42px;margin:0 auto 14px;border-radius:12px;background:#0b57d0;color:#fff;display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:700;">✦</div>
    <h2 style="margin:0 0 8px;font-size:18px;">My AI</h2>
    <p style="margin:0;font-size:13px;color:#5f6368;">로컬 서버에 연결하는 중…</p>
  </div>
</body></html>`
}

func buildErrorHTML(msg, retryURL string) string {
	esc := strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", "\n", "<br>").Replace(msg)
	return fmt.Sprintf(`<!doctype html><html lang="ko"><meta charset="utf-8">
<body style="font-family:'Malgun Gothic','Segoe UI',sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f8fafd;color:#1f1f1f;text-align:center;">
  <div style="max-width:440px;padding:30px;background:#fff;border:1px solid #e3e8ef;border-radius:20px;">
    <h2 style="margin:0 0 10px;">My AI 연결 대기</h2>
    <p style="font-size:13px;line-height:1.65;color:#5f6368;">%s</p>
    <button onclick="location.href='%s'" style="margin-top:14px;padding:8px 22px;border-radius:999px;border:0;background:#0b57d0;color:#fff;font-size:13px;font-weight:600;cursor:pointer;">다시 시도</button>
  </div>
</body></html>`, esc, retryURL)
}

func main() {
	cfg := loadConfig()
	srv := &ServerManager{cfg: cfg}
	defer srv.StopSpawned()

	targetURL := strings.TrimRight(cfg.FrontendURL, "/") + cfg.InitialPath
	dataPath := filepath.Join(os.TempDir(), "MyAI-WebView2")

	w := webview2.NewWithOptions(webview2.WebViewOptions{
		Debug:     true,
		AutoFocus: true,
		DataPath:  dataPath,
		WindowOptions: webview2.WindowOptions{
			Title:  "My AI — 로컬 AI 어시스턴트",
			Width:  1320,
			Height: 860,
			IconId: 2,
			Center: true,
		},
	})

	if w == nil {
		// Graceful fallback if WebView2 runtime is unavailable on an older Windows machine
		if ok, _ := srv.EnsureRunning(); ok {
			launchEdgeAppFallback(targetURL)
		}
		return
	}
	defer w.Destroy()

	w.SetSize(1320, 860, webview2.HintNone)
	w.Init(`window.__MYAI_WIN_APP__ = true;`)
	_ = w.Bind("__myaiWinSetTitle", func(title string) {
		w.Dispatch(func() { w.SetTitle(title) })
	})
	_ = w.Bind("__myaiWinOpenExternal", func(rawURL string) {
		openExternalURL(rawURL)
	})

	w.SetHtml(buildSplashHTML())

	go func() {
		ok, errMsg := srv.EnsureRunning()
		w.Dispatch(func() {
			if ok {
				w.Navigate(targetURL)
			} else {
				w.SetHtml(buildErrorHTML(errMsg, targetURL))
			}
		})
	}()

	w.Run()
}
