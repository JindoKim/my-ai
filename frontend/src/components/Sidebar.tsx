"use client";

import React, { useState } from "react";
import {
  Brain,
  CalendarDays,
  Check,
  Download,
  Link2,
  MessageSquare,
  Moon,
  PanelLeftClose,
  Pencil,
  Pin,
  Plus,
  Search,
  Settings,
  Sparkles,
  StickyNote,
  Sun,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import type { ChatSummary, HealthInfo, WorkspaceTab } from "@/lib/types";
import { api } from "@/lib/api";
import { formatShortDate } from "@/lib/utils";

interface Props {
  open: boolean;
  onClose: () => void;
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  chats: ChatSummary[];
  activeChatId: string | null;
  onSelectChat: (chatId: string) => void;
  onNewChat: () => void;
  onRenameChat: (chatId: string, title: string) => void;
  onPinChat: (chatId: string, pinned: boolean) => void;
  onCopyChatLink: (chatId: string) => void;
  onDeleteChat: (chatId: string) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  notesCount: number;
  pendingTodosCount: number;
  toolsEnabledCount: number;
  toolsTotalCount: number;
  memoriesCount: number;
  health: HealthInfo | null;
  dark: boolean;
  onToggleDark: () => void;
  onOpenMemories: () => void;
  onOpenSettings: () => void;
}

export function Sidebar({
  open,
  onClose,
  activeTab,
  onSelectTab,
  chats,
  activeChatId,
  onSelectChat,
  onNewChat,
  onRenameChat,
  onPinChat,
  onCopyChatLink,
  onDeleteChat,
  searchQuery,
  onSearchChange,
  notesCount,
  pendingTodosCount,
  toolsEnabledCount,
  toolsTotalCount,
  memoriesCount,
  health,
  dark,
  onToggleDark,
  onOpenMemories,
  onOpenSettings,
}: Props) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");

  if (!open) return null;

  const navItems: { id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: string | number }[] = [
    { id: "chat", label: "AI 채팅", icon: MessageSquare },
    { id: "notes", label: "개인 메모", icon: StickyNote, badge: notesCount || undefined },
    { id: "calendar", label: "캘린더 · 할 일", icon: CalendarDays, badge: pendingTodosCount || undefined },
    { id: "tools", label: "나만의 툴", icon: Wrench, badge: `${toolsEnabledCount}/${toolsTotalCount}` },
  ];

  return (
    <aside className="w-[272px] shrink-0 h-full flex flex-col bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] select-none z-40 max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:shadow-2xl">
      {/* Header (includes extra top padding inside macOS app for traffic lights) */}
      <div data-mac-drag="true" className="mac-sidebar-header flex items-center justify-between px-4 pt-3.5 pb-2.5">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center shadow-xs">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight leading-tight">My AI</div>
            <div className="flex items-center gap-1.5 text-[10.5px] text-[var(--text-muted)]">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  health?.ollama?.ok ? "bg-emerald-500" : "bg-red-500"
                }`}
              />
              <span>{health?.ollama?.ok ? "Ollama 연결됨" : "Ollama 오프라인"}</span>
              {health?.flux_ready && <span>· FLUX</span>}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition cursor-pointer"
          title="사이드바 접기"
        >
          <PanelLeftClose className="w-4 h-4" />
        </button>
      </div>

      {/* New Chat Button */}
      <div className="px-3 pb-2.5">
        <button
          type="button"
          onClick={() => {
            onSelectTab("chat");
            onNewChat();
          }}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-full bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] shadow-2xs transition cursor-pointer"
        >
          <Plus className="w-4 h-4 text-[var(--accent)]" />
          <span>새 대화 시작</span>
        </button>
      </div>

      {/* Workspace Navigation */}
      <nav className="px-2.5 pb-2 space-y-0.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-full text-xs font-medium transition cursor-pointer ${
                active
                  ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="flex-1 text-left">{item.label}</span>
              {item.badge !== undefined && (
                <span className="px-1.5 py-0.5 rounded-full text-[10.5px] tabular-nums bg-[var(--bg-canvas)]/70 text-[var(--text-muted)]">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="mx-3 my-1 border-t border-[var(--border-subtle)]" />

      {/* Search chats */}
      <div className="px-3 py-2">
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--bg-canvas)]/75 border border-[var(--border-subtle)] focus-within:border-[var(--border-strong)] transition">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
          <input
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="대화 검색…"
            className="w-full bg-transparent text-xs outline-none text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Chat List */}
      <div className="flex-1 overflow-y-auto px-2.5 pb-2 space-y-0.5">
        {chats.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-[var(--text-muted)]">
            {searchQuery ? "검색 결과가 없습니다." : "저장된 대화가 없습니다."}
          </div>
        ) : (
          chats.map((c) => {
            const selected = activeTab === "chat" && c.id === activeChatId;
            const isEditing = editingId === c.id;
            return (
              <div
                key={c.id}
                onClick={() => {
                  if (!isEditing) {
                    onSelectTab("chat");
                    onSelectChat(c.id);
                  }
                }}
                className={`group relative h-9 flex items-center gap-1.5 px-3 rounded-full text-xs leading-none transition cursor-pointer ${
                  selected
                    ? "bg-[var(--bg-hover-strong)] text-[var(--text-primary)] font-semibold"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                }`}
              >
                {c.pinned && <Pin className="w-3 h-3 text-[var(--accent)] shrink-0" />}

                {isEditing ? (
                  <div className="flex items-center gap-1 flex-1 min-w-0 h-full" onClick={(e) => e.stopPropagation()}>
                    <input
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && editTitle.trim()) {
                          onRenameChat(c.id, editTitle.trim());
                          setEditingId(null);
                        } else if (e.key === "Escape") {
                          setEditingId(null);
                        }
                      }}
                      autoFocus
                      className="flex-1 min-w-0 h-6 bg-[var(--bg-canvas)] border border-[var(--border-strong)] rounded-md px-1.5 text-xs outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (editTitle.trim()) onRenameChat(c.id, editTitle.trim());
                        setEditingId(null);
                      }}
                      className="w-6 h-6 inline-flex items-center justify-center rounded-full text-emerald-600 cursor-pointer shrink-0"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <span className="flex-1 truncate leading-5">{c.title || "새 대화"}</span>
                    <span className="text-[10px] text-[var(--text-muted)] group-hover:hidden shrink-0 leading-none">
                      {formatShortDate(c.updated_at)}
                    </span>
                    <div
                      className="hidden group-hover:flex items-center gap-0.5 shrink-0 h-6"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => onCopyChatLink(c.id)}
                        className="w-6 h-6 inline-flex items-center justify-center rounded-full hover:bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer"
                        title="채팅 링크 복사"
                      >
                        <Link2 className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onPinChat(c.id, !c.pinned)}
                        className="w-6 h-6 inline-flex items-center justify-center rounded-full hover:bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer"
                        title={c.pinned ? "고정 해제" : "상단 고정"}
                      >
                        <Pin className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(c.id);
                          setEditTitle(c.title);
                        }}
                        className="w-6 h-6 inline-flex items-center justify-center rounded-full hover:bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        title="이름 변경"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <a
                        href={api.exportChatUrl(c.id)}
                        download={`${c.title || "chat"}.md`}
                        className="w-6 h-6 inline-flex items-center justify-center rounded-full hover:bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        title="마크다운 내보내기"
                      >
                        <Download className="w-3 h-3" />
                      </a>
                      <button
                        type="button"
                        onClick={() => onDeleteChat(c.id)}
                        className="w-6 h-6 inline-flex items-center justify-center rounded-full hover:bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:text-red-600 cursor-pointer"
                        title="삭제"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Footer Controls */}
      <div className="p-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-1">
        <button
          type="button"
          onClick={onOpenMemories}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
          title="장기 메모리 관리"
        >
          <Brain className="w-3.5 h-3.5 text-[var(--accent)]" />
          <span>메모리</span>
          {memoriesCount > 0 && (
            <span className="text-[10.5px] text-[var(--text-muted)]">{memoriesCount}</span>
          )}
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleDark}
            className="p-2 rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
            title={dark ? "라이트 모드로 전환" : "다크 모드로 전환"}
          >
            {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="p-2 rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
            title="모델 및 앱 설정"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}
