import type { Metadata } from "next";
import { WorkspaceApp } from "@/components/WorkspaceApp";
import "./globals.css";

export const metadata: Metadata = {
  title: "My AI — 로컬 AI 어시스턴트",
  description: "Ollama (Gemma 4 MLX) + FLUX.2 + 커스텀 툴 워크스페이스",
};

const themeInitScript = `
(function() {
  try {
    var t = localStorage.getItem('myai-theme');
    if (t === 'dark' || (!t && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
      document.documentElement.classList.add('dark');
    }
    if (window.__MYAI_MAC_APP__ || (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.myai)) {
      document.documentElement.classList.add('mac-app');
    }
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="overflow-hidden">
        <WorkspaceApp />
        {children}
      </body>
    </html>
  );
}
