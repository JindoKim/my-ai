"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Activity, Check, ExternalLink, Link2, PanelLeftOpen } from "lucide-react";
import type {
  AppSettings,
  CalendarEvent,
  ChatDetail,
  ChatMessage,
  ChatSummary,
  FileAttachment,
  HealthInfo,
  MemoryItem,
  NoteItem,
  OllamaModel,
  ToolCallRecord,
  ToolSpec,
  WorkspaceTab,
} from "@/lib/types";
import { api, streamChatMessage } from "@/lib/api";
import {
  copyToClipboard,
  isMacApp,
  openInDefaultBrowser,
  startMacWindowDrag,
  syncMacTheme,
  syncMacWindowTitle,
  toggleMacWindowZoom,
} from "@/lib/native";
import { Sidebar } from "@/components/Sidebar";
import { ChatArea } from "@/components/ChatArea";
import { Composer } from "@/components/Composer";
import { InspectorPanel } from "@/components/InspectorPanel";
import { ToolsHub } from "@/components/ToolsHub";
import { NotesView } from "@/components/NotesView";
import { CalendarTodoView } from "@/components/CalendarTodoView";
import { MemoryModal } from "@/components/MemoryModal";
import { SettingsModal } from "@/components/SettingsModal";
import { ImageLightbox } from "@/components/ImageLightbox";

declare global {
  interface Window {
    __myaiCommand?: (cmd: string, payload?: Record<string, string>) => void;
  }
}

function parseRoute(pathname: string): { tab: WorkspaceTab; chatId: string | null } {
  if (pathname === "/notes" || pathname.startsWith("/notes/")) {
    return { tab: "notes", chatId: null };
  }
  if (pathname === "/calendar" || pathname.startsWith("/calendar/")) {
    return { tab: "calendar", chatId: null };
  }
  if (pathname === "/tools" || pathname.startsWith("/tools/")) {
    return { tab: "tools", chatId: null };
  }
  const match = pathname.match(/^\/c\/([^/]+)/);
  if (match) {
    return { tab: "chat", chatId: decodeURIComponent(match[1]) };
  }
  return { tab: "chat", chatId: null };
}

export function WorkspaceApp() {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const route = useMemo(() => parseRoute(pathname), [pathname]);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [inMacApp, setInMacApp] = useState(false);

  // Core state
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [models, setModels] = useState<OllamaModel[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [tools, setTools] = useState<ToolSpec[]>([]);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [chatSearch, setChatSearch] = useState("");
  const [activeChat, setActiveChat] = useState<ChatDetail | null>(null);

  // Personal workspace state
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);

  // Composer & stream controls
  const [selectedModel, setSelectedModel] = useState("gemma4:e4b-mlx");
  const [thinkEnabled, setThinkEnabled] = useState(true);
  const [useTools, setUseTools] = useState(true);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [streamPhase, setStreamPhase] = useState("");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [compacting, setCompacting] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [toast, setToast] = useState("");

  // Modals
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [previewImage, setPreviewImage] = useState<FileAttachment | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const streamStartRef = useRef<number>(0);
  const activeChatRef = useRef<ChatDetail | null>(null);
  activeChatRef.current = activeChat;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? "" : cur)), 3200);
  }, []);

  // Init theme, macOS app detection & responsive panels
  useEffect(() => {
    const isDark = document.documentElement.classList.contains("dark");
    setDark(isDark);
    const mac = isMacApp();
    setInMacApp(mac);
    if (mac) {
      document.documentElement.classList.add("mac-app");
      syncMacTheme(isDark);
    }
    if (window.innerWidth >= 1200) {
      setInspectorOpen(true);
    }
    if (window.innerWidth < 768) {
      setSidebarOpen(false);
    }

    if (!mac) return;
    // Allow native macOS window dragging from any empty area inside `[data-mac-drag="true"]`
    const INTERACTIVE = "button, a, input, textarea, select, [role='button'], [contenteditable='true']";
    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (!target || target.closest(INTERACTIVE)) return;
      if (target.closest("[data-mac-drag='true']")) {
        e.preventDefault();
        if (e.detail === 2) toggleMacWindowZoom();
        else startMacWindowDrag();
      }
    };
    window.addEventListener("mousedown", onMouseDown);
    return () => window.removeEventListener("mousedown", onMouseDown);
  }, []);

  const toggleDark = useCallback(() => {
    setDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle("dark", next);
      try {
        localStorage.setItem("myai-theme", next ? "dark" : "light");
      } catch {}
      syncMacTheme(next);
      return next;
    });
  }, []);

  // Elapsed timer while streaming
  useEffect(() => {
    if (!streamingMsgId) {
      setElapsedSec(0);
      return;
    }
    streamStartRef.current = Date.now();
    const id = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - streamStartRef.current) / 1000));
    }, 500);
    return () => clearInterval(id);
  }, [streamingMsgId]);

  // Loaders
  const refreshChats = useCallback(async (q = "") => {
    const res = await api.listChats(q);
    setChats(res.chats);
  }, []);

  const refreshNotes = useCallback(async () => {
    const res = await api.listNotes();
    setNotes(res.notes);
  }, []);

  const refreshCalendar = useCallback(async () => {
    const res = await api.listCalendar({ include_completed: true });
    setCalendarEvents(res.events);
  }, []);

  const refreshMemories = useCallback(async () => {
    const res = await api.listMemories();
    setMemories(res.memories);
  }, []);

  const refreshTools = useCallback(async () => {
    const res = await api.listTools();
    setTools(res.tools);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [h, mRes, sRes, tRes, cRes, nRes, calRes, memRes] = await Promise.all([
          api.health(),
          api.listModels(),
          api.getSettings(),
          api.listTools(),
          api.listChats(),
          api.listNotes(),
          api.listCalendar({ include_completed: true }),
          api.listMemories(),
        ]);
        setHealth(h);
        setModels(mRes.models);
        setSettings(sRes.settings);
        setThinkEnabled(sRes.settings.think_default);
        const preferred =
          mRes.models.find((x) => x.id === sRes.settings.default_model)?.id ||
          mRes.models[0]?.id ||
          sRes.settings.default_model;
        setSelectedModel(preferred);
        setTools(tRes.tools);
        setChats(cRes.chats);
        setNotes(nRes.notes);
        setCalendarEvents(calRes.events);
        setMemories(memRes.memories);
      } catch (e) {
        console.error(e);
        showToast("백엔드(FastAPI)에 연결할 수 없습니다. 서버 실행 상태를 확인하세요.");
      }
    })();
  }, [showToast]);

  // Debounced chat search
  useEffect(() => {
    const t = setTimeout(() => {
      refreshChats(chatSearch).catch(() => {});
    }, 220);
    return () => clearTimeout(t);
  }, [chatSearch, refreshChats]);

  const loadChat = useCallback(
    async (chatId: string) => {
      try {
        const res = await api.getChat(chatId);
        setActiveChat(res.chat);
        if (res.chat.model) setSelectedModel(res.chat.model);
      } catch (e) {
        showToast(`대화를 불러올 수 없습니다: ${e instanceof Error ? e.message : String(e)}`);
        router.replace("/");
      }
    },
    [showToast, router]
  );

  // Sync active chat from URL route (/c/[chatId] or /)
  useEffect(() => {
    if (route.tab !== "chat") return;
    if (route.chatId) {
      if (activeChatRef.current?.id !== route.chatId) {
        loadChat(route.chatId);
      }
    } else if (!streamingMsgId) {
      setActiveChat(null);
    }
  }, [route.tab, route.chatId, loadChat, streamingMsgId]);

  // Sync browser tab title & native macOS window title
  useEffect(() => {
    if (route.tab === "notes") {
      syncMacWindowTitle("개인 메모 — My AI");
    } else if (route.tab === "calendar") {
      syncMacWindowTitle("캘린더 · 할 일 — My AI");
    } else if (route.tab === "tools") {
      syncMacWindowTitle("나만의 툴 — My AI");
    } else if (activeChat?.title) {
      syncMacWindowTitle(`${activeChat.title} — My AI`);
    } else {
      syncMacWindowTitle("My AI — 로컬 AI 어시스턴트");
    }
  }, [route.tab, activeChat?.title]);

  const navigateTab = useCallback(
    (tab: WorkspaceTab) => {
      if (tab === "notes") router.push("/notes");
      else if (tab === "calendar") router.push("/calendar");
      else if (tab === "tools") router.push("/tools");
      else router.push(activeChatRef.current ? `/c/${activeChatRef.current.id}` : "/");
    },
    [router]
  );

  const navigateChat = useCallback(
    (chatId: string) => {
      router.push(`/c/${chatId}`);
    },
    [router]
  );

  const handleNewChat = useCallback(() => {
    if (streamingMsgId && activeChatRef.current) {
      api.cancelStream(activeChatRef.current.id).catch(() => {});
      abortRef.current?.abort();
      setStreamingMsgId(null);
    }
    setActiveChat(null);
    router.push("/");
  }, [streamingMsgId, router]);

  const handleCopyChatLink = useCallback(
    async (chatId?: string | null) => {
      const targetId = chatId || activeChatRef.current?.id;
      const url = targetId
        ? `${window.location.origin}/c/${targetId}`
        : window.location.href;
      try {
        await copyToClipboard(url);
        if (!chatId || chatId === activeChatRef.current?.id) {
          setLinkCopied(true);
          setTimeout(() => setLinkCopied(false), 1800);
        }
        showToast("채팅 링크를 복사했습니다.");
      } catch {
        showToast("링크 복사에 실패했습니다.");
      }
    },
    [showToast]
  );

  // Register native macOS menu & shortcut command handler
  useEffect(() => {
    window.__myaiCommand = (cmd, payload) => {
      switch (cmd) {
        case "new_chat":
          handleNewChat();
          break;
        case "copy_link":
          handleCopyChatLink();
          break;
        case "open_settings":
          setSettingsOpen(true);
          break;
        case "toggle_sidebar":
          setSidebarOpen((v) => !v);
          break;
        case "toggle_inspector":
          setInspectorOpen((v) => !v);
          break;
        case "toggle_theme":
          toggleDark();
          break;
        case "navigate":
          if (payload?.path) router.push(payload.path);
          break;
      }
    };
    return () => {
      delete window.__myaiCommand;
    };
  }, [handleNewChat, handleCopyChatLink, toggleDark, router]);

  const handleWorkspaceUpdate = useCallback(
    (target: string) => {
      if (target === "notes") {
        refreshNotes().catch(() => {});
        showToast("개인 메모가 업데이트되었습니다.");
      } else if (target === "calendar") {
        refreshCalendar().catch(() => {});
        showToast("캘린더 · 할 일이 업데이트되었습니다.");
      } else if (target === "memories") {
        refreshMemories().catch(() => {});
        showToast("장기 메모리가 저장되었습니다.");
      }
    },
    [refreshNotes, refreshCalendar, refreshMemories, showToast]
  );

  const runStream = useCallback(
    async (
      targetChatId: string,
      payload: {
        content?: string;
        file_ids?: string[];
        regenerate_from_message_id?: string;
        edit_message_id?: string;
      }
    ) => {
      const controller = new AbortController();
      abortRef.current = controller;
      setStreamPhase("loading");

      let currentAssistantId = "";

      const patchAssistant = (updater: (m: ChatMessage) => ChatMessage) => {
        setActiveChat((prev) => {
          if (!prev || prev.id !== targetChatId) return prev;
          return {
            ...prev,
            messages: prev.messages.map((m) => (m.id === currentAssistantId ? updater(m) : m)),
          };
        });
      };

      try {
        await streamChatMessage(
          targetChatId,
          {
            ...payload,
            model: selectedModel,
            think: thinkEnabled,
            use_tools: useTools,
          },
          {
            onStart: (data) => {
              currentAssistantId = data.assistant_message_id;
              setStreamingMsgId(currentAssistantId);
              const uMsg = data.user_message as ChatMessage | undefined;
              const placeholder: ChatMessage = {
                id: currentAssistantId,
                chat_id: targetChatId,
                role: "assistant",
                content: "",
                thinking: "",
                tool_calls: [],
                attachments: [],
                usage: {},
                model: data.model,
                status: "streaming",
                created_at: new Date().toISOString(),
              };

              setActiveChat((prev) => {
                if (!prev || prev.id !== targetChatId) return prev;
                let msgs = [...prev.messages];
                if (payload.regenerate_from_message_id) {
                  const idx = msgs.findIndex((m) => m.id === payload.regenerate_from_message_id);
                  if (idx >= 0) {
                    const target = msgs[idx];
                    msgs = target.role === "assistant" ? msgs.slice(0, idx) : msgs.slice(0, idx + 1);
                  }
                } else if (payload.edit_message_id && uMsg) {
                  const idx = msgs.findIndex((m) => m.id === payload.edit_message_id);
                  if (idx >= 0) msgs = [...msgs.slice(0, idx), uMsg];
                } else if (uMsg && !msgs.some((m) => m.id === uMsg.id)) {
                  msgs.push(uMsg);
                }
                msgs.push(placeholder);
                return { ...prev, messages: msgs };
              });
            },
            onStatus: (d) => setStreamPhase(d.phase),
            onThinking: (delta) => {
              setStreamPhase("thinking");
              patchAssistant((m) => ({ ...m, thinking: (m.thinking || "") + delta }));
            },
            onToken: (delta) => {
              setStreamPhase("answering");
              patchAssistant((m) => ({ ...m, content: (m.content || "") + delta }));
            },
            onToolStart: (tcRaw) => {
              const tc = tcRaw as unknown as ToolCallRecord;
              patchAssistant((m) => ({
                ...m,
                tool_calls: [...(m.tool_calls || []), tc],
              }));
            },
            onToolProgress: (prog) => {
              patchAssistant((m) => ({
                ...m,
                tool_calls: (m.tool_calls || []).map((t) =>
                  t.id === prog.id
                    ? { ...t, progress_text: prog.description, progress: prog.progress }
                    : t
                ),
              }));
            },
            onToolResult: (resRaw) => {
              const res = resRaw as unknown as ToolCallRecord;
              patchAssistant((m) => ({
                ...m,
                tool_calls: (m.tool_calls || []).map((t) => (t.id === res.id ? res : t)),
              }));
            },
            onAttachment: (att) => {
              patchAssistant((m) => ({
                ...m,
                attachments: [...(m.attachments || []), att],
              }));
            },
            onUsage: (usage) => {
              patchAssistant((m) => ({ ...m, usage: usage as ChatMessage["usage"] }));
            },
            onTitle: (d) => {
              setActiveChat((prev) => (prev && prev.id === d.chat_id ? { ...prev, title: d.title } : prev));
              setChats((prev) => prev.map((c) => (c.id === d.chat_id ? { ...c, title: d.title } : c)));
            },
            onWorkspaceUpdated: handleWorkspaceUpdate,
            onCompacted: (d) => {
              showToast(`컨텍스트 자동 압축 완료 (${d.summarized_count || 0}개 메시지 요약)`);
              loadChat(targetChatId);
            },
            onError: (msg) => {
              showToast(msg);
            },
            onDone: (d) => {
              const saved = d.message as ChatMessage | undefined;
              if (saved) {
                patchAssistant(() => saved);
              }
              setStreamingMsgId(null);
              setStreamPhase("");
              refreshChats(chatSearch).catch(() => {});
            },
          },
          controller.signal
        );
      } catch (e) {
        if ((e as Error)?.name !== "AbortError") {
          showToast(`전송 오류: ${e instanceof Error ? e.message : String(e)}`);
        }
        setStreamingMsgId(null);
        setStreamPhase("");
        loadChat(targetChatId);
      } finally {
        abortRef.current = null;
      }
    },
    [selectedModel, thinkEnabled, useTools, handleWorkspaceUpdate, loadChat, refreshChats, chatSearch, showToast]
  );

  const handleSend = async (text: string, files: FileAttachment[]) => {
    let chatId = activeChat?.id || null;
    if (!chatId) {
      const created = await api.createChat("새 대화", selectedModel);
      const detail: ChatDetail = { ...created.chat, messages: [], files: [] };
      activeChatRef.current = detail;
      setActiveChat(detail);
      setChats((prev) => [created.chat, ...prev]);
      chatId = created.chat.id;
      // Assign permanent shareable chat URL (/c/[chatId]) immediately without interrupting stream
      router.replace(`/c/${chatId}`, { scroll: false });
    }
    await runStream(chatId, {
      content: text,
      file_ids: files.map((f) => f.id),
    });
  };

  const handleStop = async () => {
    if (activeChat) {
      await api.cancelStream(activeChat.id).catch(() => {});
    }
    abortRef.current?.abort();
    setStreamingMsgId(null);
    setStreamPhase("");
  };

  const handleRegenerate = async (messageId: string) => {
    if (!activeChat) return;
    await runStream(activeChat.id, { regenerate_from_message_id: messageId });
  };

  const handleEditResend = async (messageId: string, newContent: string) => {
    if (!activeChat) return;
    await runStream(activeChat.id, { edit_message_id: messageId, content: newContent });
  };

  const handleDeleteMessage = async (messageId: string) => {
    if (!activeChat) return;
    await api.deleteMessage(activeChat.id, messageId);
    setActiveChat((prev) =>
      prev ? { ...prev, messages: prev.messages.filter((m) => m.id !== messageId) } : prev
    );
  };

  const handleCompact = async () => {
    if (!activeChat || streamingMsgId) return;
    setCompacting(true);
    try {
      const res = await api.compactChat(activeChat.id);
      if (res.compacted) {
        showToast(`이전 대화 ${res.summarized_count}건을 요약 압축했습니다.`);
        await loadChat(activeChat.id);
      } else {
        const msg =
          res.reason === "too_short"
            ? "대화가 짧아 아직 압축할 내용이 없습니다."
            : "압축할 대화가 없습니다.";
        showToast(msg);
      }
    } catch (e) {
      showToast(`압축 실패: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setCompacting(false);
    }
  };

  const handleToggleTool = async (name: string, enabled: boolean) => {
    setTools((prev) => prev.map((t) => (t.name === name ? { ...t, enabled } : t)));
    try {
      await api.toggleTool(name, enabled);
    } catch {
      refreshTools().catch(() => {});
    }
  };

  const handleReloadTools = async (): Promise<string[]> => {
    const res = await api.reloadTools();
    setTools(res.tools);
    return res.errors || [];
  };

  const handleSelectModel = async (model: string) => {
    setSelectedModel(model);
    if (activeChat) {
      await api.updateChat(activeChat.id, { model }).catch(() => {});
      setActiveChat((prev) => (prev ? { ...prev, model } : prev));
    }
  };

  const handleSaveSettings = async (patch: Partial<AppSettings>) => {
    const res = await api.updateSettings(patch);
    setSettings(res.settings);
    setThinkEnabled(res.settings.think_default);
    showToast("설정이 저장되었습니다.");
  };

  const enabledToolsCount = useMemo(() => tools.filter((t) => t.enabled).length, [tools]);
  const pendingTodosCount = useMemo(
    () => calendarEvents.filter((e) => !e.completed).length,
    [calendarEvents]
  );

  const usedTokens = useMemo(() => {
    const msgs = activeChat?.messages || [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      const u = msgs[i].usage;
      if (u && (u.total_tokens || u.prompt_tokens)) {
        return Number(u.total_tokens || (u.prompt_tokens || 0) + (u.completion_tokens || 0));
      }
    }
    return 0;
  }, [activeChat?.messages]);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Left Sidebar */}
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        activeTab={route.tab}
        onSelectTab={navigateTab}
        chats={chats}
        activeChatId={activeChat?.id || null}
        onSelectChat={navigateChat}
        onNewChat={handleNewChat}
        onRenameChat={async (id, title) => {
          await api.updateChat(id, { title });
          if (activeChat?.id === id) setActiveChat((p) => (p ? { ...p, title } : p));
          refreshChats(chatSearch);
        }}
        onPinChat={async (id, pinned) => {
          await api.updateChat(id, { pinned });
          refreshChats(chatSearch);
        }}
        onCopyChatLink={(id) => handleCopyChatLink(id)}
        onDeleteChat={async (id) => {
          await api.deleteChat(id);
          if (activeChat?.id === id) {
            setActiveChat(null);
            router.push("/");
          }
          refreshChats(chatSearch);
        }}
        searchQuery={chatSearch}
        onSearchChange={setChatSearch}
        notesCount={notes.length}
        pendingTodosCount={pendingTodosCount}
        toolsEnabledCount={enabledToolsCount}
        toolsTotalCount={tools.length}
        memoriesCount={memories.length}
        health={health}
        dark={dark}
        onToggleDark={toggleDark}
        onOpenMemories={() => setMemoryOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 h-full flex flex-col relative overflow-hidden">
        {/* Top bar */}
        {(route.tab === "chat" || !sidebarOpen) && (
          <header
            data-mac-drag="true"
            className={`flex items-center justify-between gap-3 px-4 py-2.5 border-b border-[var(--border-subtle)]/70 shrink-0 bg-[var(--bg-canvas)]/90 backdrop-blur-sm select-none ${
              !sidebarOpen ? "mac-main-header-collapsed" : "mac-main-header"
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {!sidebarOpen && (
                <button
                  type="button"
                  onClick={() => setSidebarOpen(true)}
                  className="p-1.5 rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition cursor-pointer"
                  title="사이드바 열기"
                >
                  <PanelLeftOpen className="w-4.5 h-4.5" />
                </button>
              )}
              {route.tab === "chat" && (
                <div className="flex items-center gap-2 min-w-0">
                  <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                    {activeChat?.title || "새 대화"}
                  </div>
                  {activeChat?.id && (
                    <span className="hidden sm:inline-block font-mono text-[11px] text-[var(--text-muted)]/75 truncate max-w-[130px]">
                      /c/{activeChat.id.slice(0, 8)}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {route.tab === "chat" && activeChat?.id && (
                <button
                  type="button"
                  onClick={() => handleCopyChatLink(activeChat.id)}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] transition cursor-pointer whitespace-nowrap"
                  title={`${typeof window !== "undefined" ? window.location.origin : ""}/c/${activeChat.id} 링크 복사`}
                >
                  {linkCopied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Link2 className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">{linkCopied ? "복사됨" : "링크 복사"}</span>
                </button>
              )}

              {inMacApp && (
                <button
                  type="button"
                  onClick={() => openInDefaultBrowser(window.location.href)}
                  className="inline-flex items-center justify-center w-8 h-8 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] transition cursor-pointer"
                  title="기본 웹 브라우저에서 열기"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              )}

              {route.tab === "chat" && !inspectorOpen && (
                <button
                  type="button"
                  onClick={() => setInspectorOpen(true)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-xs font-medium transition cursor-pointer whitespace-nowrap"
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      streamingMsgId ? "bg-[var(--accent)] animate-pulse" : "bg-[var(--text-muted)]/50"
                    }`}
                  />
                  <Activity className="w-3.5 h-3.5" />
                  <span>작업 상태</span>
                </button>
              )}
            </div>
          </header>
        )}

        {/* Active View */}
        {route.tab === "chat" && (
          <div className="flex-1 min-h-0 flex flex-col">
            <ChatArea
              messages={activeChat?.messages || []}
              streamingMsgId={streamingMsgId}
              elapsedSec={elapsedSec}
              streamPhase={streamPhase}
              compactedSummary={activeChat?.context_summary || ""}
              onQuickPrompt={(p) => handleSend(p, [])}
              onRegenerate={handleRegenerate}
              onEditResend={handleEditResend}
              onDeleteMessage={handleDeleteMessage}
              onPreviewImage={setPreviewImage}
            />
            <Composer
              models={models}
              selectedModel={selectedModel}
              onSelectModel={handleSelectModel}
              thinkEnabled={thinkEnabled}
              onToggleThink={() => setThinkEnabled((v) => !v)}
              useTools={useTools}
              onToggleTools={() => setUseTools((v) => !v)}
              activeToolCount={enabledToolsCount}
              isStreaming={Boolean(streamingMsgId)}
              onSend={handleSend}
              onStop={handleStop}
              onCompact={handleCompact}
              compacting={compacting}
              usedTokens={usedTokens}
              settings={settings}
              hasCompactedSummary={Boolean(activeChat?.context_summary)}
              chatId={activeChat?.id || null}
            />
          </div>
        )}

        {route.tab === "notes" && <NotesView notes={notes} onRefresh={refreshNotes} />}

        {route.tab === "calendar" && (
          <CalendarTodoView events={calendarEvents} onRefresh={refreshCalendar} />
        )}

        {route.tab === "tools" && (
          <ToolsHub
            tools={tools}
            onToggleTool={handleToggleTool}
            onReloadTools={handleReloadTools}
            onWorkspaceChange={handleWorkspaceUpdate}
            onPreviewImage={setPreviewImage}
          />
        )}

        {/* Toast Notification */}
        {toast && (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[var(--text-primary)] text-[var(--bg-canvas)] text-xs font-medium shadow-lg">
            {toast}
          </div>
        )}
      </main>

      {/* Right Inspector Panel (Chat tab) */}
      {route.tab === "chat" && (
        <InspectorPanel
          open={inspectorOpen}
          onClose={() => setInspectorOpen(false)}
          messages={activeChat?.messages || []}
          tools={tools}
          onToggleTool={handleToggleTool}
          onPreviewImage={setPreviewImage}
        />
      )}

      {/* Modals */}
      <MemoryModal
        open={memoryOpen}
        onClose={() => setMemoryOpen(false)}
        memories={memories}
        onRefresh={refreshMemories}
      />
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        models={models}
        onSave={handleSaveSettings}
      />
      <ImageLightbox image={previewImage} onClose={() => setPreviewImage(null)} />
    </div>
  );
}
