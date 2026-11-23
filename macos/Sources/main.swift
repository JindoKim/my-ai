import AppKit
import Foundation
import WebKit

// MARK: - Configuration

struct AppConfig {
    let projectRoot: String
    let frontendURL: URL
    let backendHealthURL: URL
    let ollamaVersionURL: URL
    let backendPort: Int
    let frontendPort: Int

    static func load() -> AppConfig {
        let env = ProcessInfo.processInfo.environment
        let plistRoot = Bundle.main.object(forInfoDictionaryKey: "MyAIProjectRoot") as? String
        let root = env["MYAI_PROJECT_ROOT"]
            ?? plistRoot
            ?? URL(fileURLWithPath: Bundle.main.bundlePath).deletingLastPathComponent().deletingLastPathComponent().path

        let fPort = Int(env["FRONTEND_PORT"] ?? "3000") ?? 3000
        let bPort = Int(env["BACKEND_PORT"] ?? "8000") ?? 8000

        let fStr = env["MYAI_APP_URL"] ?? "http://localhost:\(fPort)"
        let bStr = env["MYAI_API_URL"] ?? "http://127.0.0.1:\(bPort)"
        let oStr = env["OLLAMA_BASE_URL"] ?? "http://127.0.0.1:11434"

        return AppConfig(
            projectRoot: root,
            frontendURL: URL(string: fStr)!,
            backendHealthURL: URL(string: "\(bStr)/api/health")!,
            ollamaVersionURL: URL(string: "\(oStr)/api/version")!,
            backendPort: bPort,
            frontendPort: fPort
        )
    }
}

// MARK: - Local Server Lifecycle Manager (Co-dev safe!)

final class ServerManager {
    private let config: AppConfig
    private var spawnedBackend: Process?
    private var spawnedFrontend: Process?

    init(config: AppConfig) {
        self.config = config
    }

    func isReachable(_ url: URL, timeout: TimeInterval = 1.2) -> Bool {
        let sem = DispatchSemaphore(value: 0)
        var ok = false
        var req = URLRequest(url: url, timeoutInterval: timeout)
        req.cachePolicy = .reloadIgnoringLocalAndRemoteCacheData
        let task = URLSession.shared.dataTask(with: req) { _, resp, _ in
            if let http = resp as? HTTPURLResponse, (200..<500).contains(http.statusCode) {
                ok = true
            }
            sem.signal()
        }
        task.resume()
        _ = sem.wait(timeout: .now() + timeout + 0.3)
        return ok
    }

    func ensureServersRunning(
        statusUpdate: @escaping (String) -> Void,
        completion: @escaping (Bool, String?) -> Void
    ) {
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self = self else { return }

            // Fast path: if both servers are already running (e.g., `bash run.sh` co-dev), attach instantly!
            let frontUp = self.isReachable(self.config.frontendURL)
            let backUp = self.isReachable(self.config.backendHealthURL)
            if frontUp && backUp {
                DispatchQueue.main.async { completion(true, nil) }
                return
            }

            // 1) Ensure local Ollama is running (never downloads models!)
            if !self.isReachable(self.config.ollamaVersionURL) {
                DispatchQueue.main.async { statusUpdate("로컬 Ollama를 시작하는 중…") }
                let ollamaApp = URL(fileURLWithPath: "/Applications/Ollama.app")
                if FileManager.default.fileExists(atPath: ollamaApp.path) {
                    NSWorkspace.shared.openApplication(
                        at: ollamaApp,
                        configuration: NSWorkspace.OpenConfiguration(),
                        completionHandler: nil
                    )
                }
                for _ in 0..<15 {
                    if self.isReachable(self.config.ollamaVersionURL) { break }
                    Thread.sleep(forTimeInterval: 0.5)
                }
            }

            // 2) Start FastAPI backend if not already running
            if !backUp {
                DispatchQueue.main.async { statusUpdate("FastAPI 백엔드를 시작하는 중…") }
                self.startBackend()
                for _ in 0..<40 {
                    if self.isReachable(self.config.backendHealthURL) { break }
                    Thread.sleep(forTimeInterval: 0.35)
                }
            }

            // 3) Start Next.js frontend if not already running
            if !frontUp {
                DispatchQueue.main.async { statusUpdate("Next.js 클라이언트를 시작하는 중…") }
                self.startFrontend()
                for _ in 0..<60 {
                    if self.isReachable(self.config.frontendURL) { break }
                    Thread.sleep(forTimeInterval: 0.4)
                }
            }

            let ready = self.isReachable(self.config.frontendURL)
            DispatchQueue.main.async {
                if ready {
                    completion(true, nil)
                } else {
                    completion(false, "로컬 서버(\(self.config.frontendURL.absoluteString))에 연결할 수 없습니다.\n터미널에서 `bash run.sh` 실행 로그를 확인해 주세요.")
                }
            }
        }
    }

    private func openLogHandle(_ path: String) -> FileHandle {
        FileManager.default.createFile(atPath: path, contents: nil, attributes: nil)
        return FileHandle(forWritingAtPath: path) ?? FileHandle.nullDevice
    }

    private func startBackend() {
        let root = config.projectRoot
        let uvicorn = "\(root)/.venv/bin/uvicorn"
        guard FileManager.default.isExecutableFile(atPath: uvicorn) else { return }

        let proc = Process()
        proc.currentDirectoryURL = URL(fileURLWithPath: root)
        proc.executableURL = URL(fileURLWithPath: uvicorn)
        proc.arguments = [
            "app.main:app",
            "--host", "127.0.0.1",
            "--port", String(config.backendPort),
        ]
        var env = ProcessInfo.processInfo.environment
        env["PYTHONPATH"] = "\(root)/backend"
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:\(env["PATH"] ?? "")"
        proc.environment = env
        let logHandle = openLogHandle("/tmp/myai-app-backend.log")
        proc.standardOutput = logHandle
        proc.standardError = logHandle
        try? proc.run()
        spawnedBackend = proc
    }

    private func startFrontend() {
        let root = config.projectRoot
        let frontDir = "\(root)/frontend"
        let nodePath = FileManager.default.isExecutableFile(atPath: "/opt/homebrew/bin/node")
            ? "/opt/homebrew/bin/node"
            : "/usr/local/bin/node"
        let nextBin = "\(frontDir)/node_modules/next/dist/bin/next"
        guard FileManager.default.isExecutableFile(atPath: nodePath),
              FileManager.default.fileExists(atPath: nextBin) else { return }

        // Spawn next directly (no npm wrapper) so quit cleanly terminates the server with zero orphans
        let forceDev = ProcessInfo.processInfo.environment["MYAI_DEV"] == "1"
        let hasBuild = FileManager.default.fileExists(atPath: "\(frontDir)/.next/BUILD_ID")
        let nextArgs = (!forceDev && hasBuild)
            ? [nextBin, "start", "-p", String(config.frontendPort)]
            : [nextBin, "dev", "--turbopack", "-p", String(config.frontendPort)]

        let proc = Process()
        proc.currentDirectoryURL = URL(fileURLWithPath: frontDir)
        proc.executableURL = URL(fileURLWithPath: nodePath)
        proc.arguments = nextArgs
        var env = ProcessInfo.processInfo.environment
        env["NEXT_TELEMETRY_DISABLED"] = "1"
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:\(env["PATH"] ?? "")"
        proc.environment = env
        let logHandle = openLogHandle("/tmp/myai-app-frontend.log")
        proc.standardOutput = logHandle
        proc.standardError = logHandle
        try? proc.run()
        spawnedFrontend = proc
    }

    func stopSpawnedServers() {
        // Only terminate servers that this app instance launched (never kill user's `run.sh` dev servers!)
        for proc in [spawnedFrontend, spawnedBackend].compactMap({ $0 }) {
            if proc.isRunning {
                proc.terminate()
            }
        }
        spawnedFrontend = nil
        spawnedBackend = nil
    }
}

// MARK: - Top Titlebar Drag Area

final class TitlebarDragView: NSView {
    override var mouseDownCanMoveWindow: Bool { true }

    override func mouseDown(with event: NSEvent) {
        if event.clickCount == 2 {
            window?.performZoom(nil)
        } else {
            window?.performDrag(with: event)
        }
    }
}

// MARK: - Main Application Delegate

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKDownloadDelegate {
    private let config = AppConfig.load()
    private lazy var serverManager = ServerManager(config: config)

    private var window: NSWindow!
    private var webView: WKWebView!
    private var loadingOverlay: NSView!
    private var loadingLabel: NSTextField!
    private var statusItem: NSStatusItem?

    private var pendingDeepLinkPath: String?
    private var downloadDestinations: [ObjectIdentifier: URL] = [:]
    private var lastLeftMouseDownEvent: NSEvent?
    private var mouseMonitor: Any?

    func applicationDidFinishLaunching(_ notification: Notification) {
        setupMainMenu()
        setupStatusBarItem()
        setupWindowAndWebView()
        mouseMonitor = NSEvent.addLocalMonitorForEvents(matching: .leftMouseDown) { [weak self] event in
            self?.lastLeftMouseDownEvent = event
            return event
        }

        // Ensure servers are running, then load Next.js client
        serverManager.ensureServersRunning(
            statusUpdate: { [weak self] msg in
                self?.loadingLabel.stringValue = msg
            },
            completion: { [weak self] ok, errMsg in
                guard let self = self else { return }
                if ok {
                    let targetURL: URL
                    if let path = self.pendingDeepLinkPath,
                       let u = URL(string: path, relativeTo: self.config.frontendURL) {
                        targetURL = u
                        self.pendingDeepLinkPath = nil
                    } else {
                        targetURL = self.config.frontendURL
                    }
                    self.webView.load(URLRequest(url: targetURL))
                } else {
                    self.showErrorHTML(errMsg ?? "서버에 연결할 수 없습니다.")
                }
            }
        )
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag {
            window.makeKeyAndOrderFront(nil)
        }
        NSApp.activate(ignoringOtherApps: true)
        return true
    }

    func applicationWillTerminate(_ notification: Notification) {
        serverManager.stopSpawnedServers()
    }

    // Handle custom URL scheme: myai://c/<chatId>, myai://notes, myai://calendar, myai://tools
    func application(_ application: NSApplication, open urls: [URL]) {
        guard let url = urls.first, url.scheme?.lowercased() == "myai" else { return }
        let host = url.host ?? ""
        let pathPart = url.path
        let routePath: String
        if host.isEmpty {
            routePath = pathPart.isEmpty ? "/" : pathPart
        } else {
            routePath = "/\(host)\(pathPart)"
        }

        if window != nil && webView != nil && loadingOverlay.isHidden {
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            sendJSCommand("navigate", payload: ["path": routePath])
        } else {
            pendingDeepLinkPath = routePath
        }
    }

    // MARK: - Window & WebView Setup

    private func setupWindowAndWebView() {
        let contentRect = NSRect(x: 0, y: 0, width: 1320, height: 860)
        window = NSWindow(
            contentRect: contentRect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.title = "My AI"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.minSize = NSSize(width: 680, height: 520)
        window.isReleasedWhenClosed = false
        window.center()
        window.setFrameAutosaveName("MyAIMainWindow")

        let container = NSView(frame: contentRect)
        container.autoresizingMask = [.width, .height]
        window.contentView = container

        // Configure WKWebView with JS bridge & native app marker
        let wkConfig = WKWebViewConfiguration()
        wkConfig.preferences.javaScriptCanOpenWindowsAutomatically = true
        let ucc = WKUserContentController()
        ucc.add(self, name: "myai")
        let initJS = """
        window.__MYAI_MAC_APP__ = true;
        document.documentElement.classList.add('mac-app');
        """
        ucc.addUserScript(WKUserScript(source: initJS, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        wkConfig.userContentController = ucc

        webView = WKWebView(frame: container.bounds, configuration: wkConfig)
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        if #available(macOS 13.3, *) {
            webView.isInspectable = true
        }
        container.addSubview(webView)

        // Top window drag strips (28px over sidebar traffic-light header + 12px along very top edge)
        // Keeps all top-bar buttons 100% clickable with zero overlap.
        let topEdgeDrag = TitlebarDragView(frame: NSRect(x: 0, y: contentRect.height - 12, width: contentRect.width, height: 12))
        topEdgeDrag.autoresizingMask = [.width, .minYMargin]
        container.addSubview(topEdgeDrag)

        let sidebarDrag = TitlebarDragView(frame: NSRect(x: 0, y: contentRect.height - 32, width: 268, height: 32))
        sidebarDrag.autoresizingMask = [.minYMargin]
        container.addSubview(sidebarDrag)

        // Sleek native splash overlay shown briefly while booting local servers
        loadingOverlay = NSView(frame: container.bounds)
        loadingOverlay.autoresizingMask = [.width, .height]
        loadingOverlay.wantsLayer = true
        loadingOverlay.layer?.backgroundColor = NSColor.windowBackgroundColor.cgColor

        let stack = NSStackView()
        stack.orientation = .vertical
        stack.alignment = .centerX
        stack.spacing = 12
        stack.translatesAutoresizingMaskIntoConstraints = false

        let spinner = NSProgressIndicator()
        spinner.style = .spinning
        spinner.controlSize = .regular
        spinner.startAnimation(nil)

        let titleLbl = NSTextField(labelWithString: "My AI")
        titleLbl.font = NSFont.systemFont(ofSize: 20, weight: .bold)

        loadingLabel = NSTextField(labelWithString: "로컬 서버에 연결하는 중…")
        loadingLabel.font = NSFont.systemFont(ofSize: 13)
        loadingLabel.textColor = .secondaryLabelColor

        stack.addArrangedSubview(spinner)
        stack.addArrangedSubview(titleLbl)
        stack.addArrangedSubview(loadingLabel)
        loadingOverlay.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: loadingOverlay.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: loadingOverlay.centerYAnchor),
        ])
        container.addSubview(loadingOverlay)

        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    private func showErrorHTML(_ message: String) {
        loadingOverlay.isHidden = true
        let escaped = message
            .replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: "\n", with: "<br>")
        let html = """
        <!doctype html><html lang="ko"><meta charset="utf-8">
        <body style="font-family:-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f8fafd;color:#1f1f1f;text-align:center;">
          <div style="max-width:420px;padding:32px;background:#fff;border:1px solid #e3e8ef;border-radius:20px;">
            <h2 style="margin:0 0 10px;">My AI 연결 대기</h2>
            <p style="font-size:13px;line-height:1.6;color:#5f6368;">\(escaped)</p>
            <button onclick="location.href='\(config.frontendURL.absoluteString)'"
              style="margin-top:14px;padding:8px 20px;border-radius:999px;border:0;background:#0b57d0;color:#fff;font-size:13px;font-weight:600;cursor:pointer;">
              다시 시도
            </button>
          </div>
        </body></html>
        """
        webView.loadHTMLString(html, baseURL: nil)
    }

    // MARK: - Native Menu Bar & Tray Icon

    private func setupStatusBarItem() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        if let btn = item.button {
            btn.image = NSImage(systemSymbolName: "sparkles", accessibilityDescription: "My AI")
        }
        let menu = NSMenu()
        menu.addItem(NSMenuItem(title: "My AI 열기", action: #selector(bringToFront), keyEquivalent: ""))
        menu.addItem(NSMenuItem(title: "새 대화", action: #selector(menuNewChat), keyEquivalent: ""))
        menu.addItem(NSMenuItem(title: "현재 채팅 링크 복사", action: #selector(menuCopyLink), keyEquivalent: ""))
        menu.addItem(NSMenuItem(title: "웹 브라우저에서 열기", action: #selector(menuOpenInBrowser), keyEquivalent: ""))
        menu.addItem(.separator())
        menu.addItem(NSMenuItem(title: "My AI 종료", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))
        item.menu = menu
        statusItem = item
    }

    private func setupMainMenu() {
        let mainMenu = NSMenu()

        // App menu
        let appItem = NSMenuItem()
        let appMenu = NSMenu(title: "My AI")
        appMenu.addItem(NSMenuItem(title: "My AI에 관하여", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: ""))
        appMenu.addItem(.separator())
        appMenu.addItem(NSMenuItem(title: "설정…", action: #selector(menuOpenSettings), keyEquivalent: ","))
        appMenu.addItem(.separator())
        appMenu.addItem(NSMenuItem(title: "My AI 가리기", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h"))
        appMenu.addItem(NSMenuItem(title: "My AI 종료", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))
        appItem.submenu = appMenu
        mainMenu.addItem(appItem)

        // File menu
        let fileItem = NSMenuItem()
        let fileMenu = NSMenu(title: "파일")
        fileMenu.addItem(NSMenuItem(title: "새 대화", action: #selector(menuNewChat), keyEquivalent: "n"))
        let copyLinkItem = NSMenuItem(title: "현재 채팅 링크 복사", action: #selector(menuCopyLink), keyEquivalent: "c")
        copyLinkItem.keyEquivalentModifierMask = [.command, .shift]
        fileMenu.addItem(copyLinkItem)
        fileMenu.addItem(NSMenuItem(title: "기본 웹 브라우저에서 열기", action: #selector(menuOpenInBrowser), keyEquivalent: "o"))
        fileMenu.addItem(.separator())
        fileMenu.addItem(NSMenuItem(title: "창 닫기", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w"))
        fileItem.submenu = fileMenu
        mainMenu.addItem(fileItem)

        // Edit menu (essential for Cmd+C/V/X/A/Z inside WKWebView!)
        let editItem = NSMenuItem()
        let editMenu = NSMenu(title: "편집")
        editMenu.addItem(NSMenuItem(title: "실행 취소", action: Selector(("undo:")), keyEquivalent: "z"))
        let redoItem = NSMenuItem(title: "다시 실행", action: Selector(("redo:")), keyEquivalent: "z")
        redoItem.keyEquivalentModifierMask = [.command, .shift]
        editMenu.addItem(redoItem)
        editMenu.addItem(.separator())
        editMenu.addItem(NSMenuItem(title: "오려두기", action: #selector(NSText.cut(_:)), keyEquivalent: "x"))
        editMenu.addItem(NSMenuItem(title: "복사", action: #selector(NSText.copy(_:)), keyEquivalent: "c"))
        editMenu.addItem(NSMenuItem(title: "붙여넣기", action: #selector(NSText.paste(_:)), keyEquivalent: "v"))
        editMenu.addItem(NSMenuItem(title: "모두 선택", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a"))
        editItem.submenu = editMenu
        mainMenu.addItem(editItem)

        // View menu
        let viewItem = NSMenuItem()
        let viewMenu = NSMenu(title: "보기")
        viewMenu.addItem(NSMenuItem(title: "새로고침", action: #selector(menuReload), keyEquivalent: "r"))
        viewMenu.addItem(.separator())
        viewMenu.addItem(NSMenuItem(title: "사이드바 토글", action: #selector(menuToggleSidebar), keyEquivalent: "\\"))
        let inspItem = NSMenuItem(title: "작업 상태 패널 토글", action: #selector(menuToggleInspector), keyEquivalent: "\\")
        inspItem.keyEquivalentModifierMask = [.command, .shift]
        viewMenu.addItem(inspItem)
        let themeItem = NSMenuItem(title: "라이트 / 다크 모드 전환", action: #selector(menuToggleTheme), keyEquivalent: "d")
        themeItem.keyEquivalentModifierMask = [.command, .shift]
        viewMenu.addItem(themeItem)
        viewMenu.addItem(.separator())
        viewMenu.addItem(NSMenuItem(title: "확대", action: #selector(menuZoomIn), keyEquivalent: "+"))
        viewMenu.addItem(NSMenuItem(title: "축소", action: #selector(menuZoomOut), keyEquivalent: "-"))
        viewMenu.addItem(NSMenuItem(title: "원래 크기", action: #selector(menuZoomReset), keyEquivalent: "0"))
        viewItem.submenu = viewMenu
        mainMenu.addItem(viewItem)

        // Navigate menu
        let navItem = NSMenuItem()
        let navMenu = NSMenu(title: "이동")
        navMenu.addItem(NSMenuItem(title: "뒤로", action: #selector(menuBack), keyEquivalent: "["))
        navMenu.addItem(NSMenuItem(title: "앞으로", action: #selector(menuForward), keyEquivalent: "]"))
        navMenu.addItem(.separator())
        navMenu.addItem(NSMenuItem(title: "AI 채팅", action: #selector(menuGoChat), keyEquivalent: "1"))
        navMenu.addItem(NSMenuItem(title: "개인 메모", action: #selector(menuGoNotes), keyEquivalent: "2"))
        navMenu.addItem(NSMenuItem(title: "캘린더 · 할 일", action: #selector(menuGoCalendar), keyEquivalent: "3"))
        navMenu.addItem(NSMenuItem(title: "나만의 툴", action: #selector(menuGoTools), keyEquivalent: "4"))
        navItem.submenu = navMenu
        mainMenu.addItem(navItem)

        // Window menu
        let winItem = NSMenuItem()
        let winMenu = NSMenu(title: "창")
        winMenu.addItem(NSMenuItem(title: "최소화", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m"))
        winMenu.addItem(NSMenuItem(title: "확대/축소", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: ""))
        winItem.submenu = winMenu
        mainMenu.addItem(winItem)

        NSApp.mainMenu = mainMenu
        NSApp.windowsMenu = winMenu
    }

    // MARK: - Menu Actions

    private func sendJSCommand(_ cmd: String, payload: [String: String] = [:]) {
        guard let data = try? JSONSerialization.data(withJSONObject: payload),
              let json = String(data: data, encoding: .utf8) else { return }
        webView?.evaluateJavaScript("window.__myaiCommand && window.__myaiCommand('\(cmd)', \(json));", completionHandler: nil)
    }

    @objc private func bringToFront() {
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    @objc private func menuNewChat() { bringToFront(); sendJSCommand("new_chat") }
    @objc private func menuCopyLink() { sendJSCommand("copy_link") }
    @objc private func menuOpenSettings() { bringToFront(); sendJSCommand("open_settings") }
    @objc private func menuToggleSidebar() { sendJSCommand("toggle_sidebar") }
    @objc private func menuToggleInspector() { sendJSCommand("toggle_inspector") }
    @objc private func menuToggleTheme() { sendJSCommand("toggle_theme") }
    @objc private func menuReload() { webView.reload() }
    @objc private func menuBack() { if webView.canGoBack { webView.goBack() } }
    @objc private func menuForward() { if webView.canGoForward { webView.goForward() } }
    @objc private func menuZoomIn() { webView.pageZoom = min(2.0, webView.pageZoom + 0.1) }
    @objc private func menuZoomOut() { webView.pageZoom = max(0.6, webView.pageZoom - 0.1) }
    @objc private func menuZoomReset() { webView.pageZoom = 1.0 }
    @objc private func menuGoChat() { bringToFront(); sendJSCommand("navigate", payload: ["path": "/"]) }
    @objc private func menuGoNotes() { bringToFront(); sendJSCommand("navigate", payload: ["path": "/notes"]) }
    @objc private func menuGoCalendar() { bringToFront(); sendJSCommand("navigate", payload: ["path": "/calendar"]) }
    @objc private func menuGoTools() { bringToFront(); sendJSCommand("navigate", payload: ["path": "/tools"]) }

    @objc private func menuOpenInBrowser() {
        let target = webView.url ?? config.frontendURL
        NSWorkspace.shared.open(target)
    }

    // MARK: - JS Bridge (`window.webkit.messageHandlers.myai`)

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let action = body["action"] as? String else { return }

        switch action {
        case "copy":
            if let text = body["text"] as? String {
                let pb = NSPasteboard.general
                pb.clearContents()
                pb.setString(text, forType: .string)
            }
        case "setTitle":
            if let title = body["title"] as? String {
                window.title = title
            }
        case "setTheme":
            if let dark = body["dark"] as? Bool {
                window.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
            }
        case "openExternal":
            if let urlStr = body["url"] as? String, let url = URL(string: urlStr) {
                NSWorkspace.shared.open(url)
            }
        case "startDrag":
            if let event = lastLeftMouseDownEvent ?? NSApp.currentEvent {
                window.performDrag(with: event)
            }
        case "toggleZoom":
            window.performZoom(nil)
        default:
            break
        }
    }

    // MARK: - WKNavigationDelegate (Local links inside app, external in Safari/Chrome, downloads via WKDownload)

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loadingOverlay.isHidden = true
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let nsErr = error as NSError
        if nsErr.code == NSURLErrorCancelled { return }
        showErrorHTML("페이지를 불러오지 못했습니다: \(error.localizedDescription)")
    }

    private func isLocalHost(_ url: URL) -> Bool {
        guard let host = url.host?.lowercased() else { return false }
        return host == "localhost" || host == "127.0.0.1"
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.allow)
            return
        }

        // File downloads from local FastAPI (/api/files/.../content?download=1 or /export)
        if isLocalHost(url) && (url.path.contains("/api/files/") && (url.query?.contains("download=1") == true) || url.path.hasSuffix("/export")) {
            decisionHandler(.download)
            return
        }

        // External web URLs open in default browser
        if !isLocalHost(url) && (url.scheme == "http" || url.scheme == "https") {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel)
            return
        }

        decisionHandler(.allow)
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationResponse: WKNavigationResponse,
        decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
    ) {
        if let http = navigationResponse.response as? HTTPURLResponse,
           let disp = http.value(forHTTPHeaderField: "Content-Disposition"),
           disp.lowercased().contains("attachment") {
            decisionHandler(.download)
            return
        }
        decisionHandler(navigationResponse.canShowMIMEType ? .allow : .download)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    // MARK: - WKUIDelegate (Native File Upload Panel, target="_blank", alert/confirm)

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = navigationAction.request.url {
            if isLocalHost(url) {
                webView.load(navigationAction.request)
            } else {
                NSWorkspace.shared.open(url)
            }
        }
        return nil
    }

    func webView(
        _ webView: WKWebView,
        runOpenPanelWith parameters: WKOpenPanelParameters,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping ([URL]?) -> Void
    ) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.beginSheetModal(for: window) { resp in
            completionHandler(resp == .OK ? panel.urls : nil)
        }
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        let alert = NSAlert()
        alert.messageText = "My AI"
        alert.informativeText = message
        alert.addButton(withTitle: "확인")
        alert.beginSheetModal(for: window) { _ in completionHandler() }
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        let alert = NSAlert()
        alert.messageText = "My AI"
        alert.informativeText = message
        alert.addButton(withTitle: "확인")
        alert.addButton(withTitle: "취소")
        alert.beginSheetModal(for: window) { resp in
            completionHandler(resp == .alertFirstButtonReturn)
        }
    }

    // MARK: - WKDownloadDelegate (Native Save Dialog + Reveal in Finder)

    func download(
        _ download: WKDownload,
        decideDestinationUsing response: URLResponse,
        suggestedFilename: String,
        completionHandler: @escaping (URL?) -> Void
    ) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        panel.beginSheetModal(for: window) { [weak self] resp in
            if resp == .OK, let dest = panel.url {
                try? FileManager.default.removeItem(at: dest)
                self?.downloadDestinations[ObjectIdentifier(download)] = dest
                completionHandler(dest)
            } else {
                completionHandler(nil)
            }
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        if let dest = downloadDestinations.removeValue(forKey: ObjectIdentifier(download)) {
            NSWorkspace.shared.activateFileViewerSelecting([dest])
        }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        downloadDestinations.removeValue(forKey: ObjectIdentifier(download))
    }
}

// MARK: - Entrypoint

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
