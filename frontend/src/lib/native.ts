/**
 * Bridge between the shared Next.js client and native desktop shells:
 * - macOS App (WKWebView: window.webkit.messageHandlers.myai)
 * - Windows App (WebView2: window.__myaiWinSetTitle / __myaiWinOpenExternal)
 * - Standard Web browsers (graceful fallbacks)
 */

declare global {
  interface Window {
    __MYAI_MAC_APP__?: boolean;
    __MYAI_WIN_APP__?: boolean;
    __myaiWinSetTitle?: (title: string) => void;
    __myaiWinOpenExternal?: (url: string) => void;
    webkit?: {
      messageHandlers?: {
        myai?: {
          postMessage: (payload: Record<string, unknown>) => void;
        };
      };
    };
  }
}

export function isMacApp(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(window.__MYAI_MAC_APP__ || window.webkit?.messageHandlers?.myai);
}

export function isWindowsApp(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(window.__MYAI_WIN_APP__ || window.__myaiWinSetTitle);
}

export function isDesktopApp(): boolean {
  return isMacApp() || isWindowsApp();
}

export function postToMacApp(action: string, data: Record<string, unknown> = {}): boolean {
  if (typeof window === "undefined") return false;
  const handler = window.webkit?.messageHandlers?.myai;
  if (!handler) return false;
  try {
    handler.postMessage({ action, ...data });
    return true;
  } catch {
    return false;
  }
}

export async function copyToClipboard(text: string): Promise<void> {
  if (postToMacApp("copy", { text })) {
    return;
  }
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  document.execCommand("copy");
  document.body.removeChild(ta);
}

export function syncMacWindowTitle(title: string): void {
  if (typeof document !== "undefined") {
    document.title = title;
  }
  postToMacApp("setTitle", { title });
  if (typeof window !== "undefined" && window.__myaiWinSetTitle) {
    try {
      window.__myaiWinSetTitle(title);
    } catch {}
  }
}

export function syncMacTheme(dark: boolean): void {
  postToMacApp("setTheme", { dark });
}

export function openInDefaultBrowser(url: string): void {
  if (postToMacApp("openExternal", { url })) return;
  if (typeof window !== "undefined" && window.__myaiWinOpenExternal) {
    try {
      window.__myaiWinOpenExternal(url);
      return;
    } catch {}
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

export function startMacWindowDrag(): void {
  postToMacApp("startDrag");
}

export function toggleMacWindowZoom(): void {
  postToMacApp("toggleZoom");
}
