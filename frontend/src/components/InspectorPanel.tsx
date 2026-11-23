"use client";

import React, { useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  FolderOpen,
  Loader2,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { ChatMessage, FileAttachment, ToolCallRecord, ToolSpec } from "@/lib/types";
import { resolveFileUrl } from "@/lib/api";
import { formatBytes, formatDuration, summarizeToolArgs } from "@/lib/utils";
import { ToolIcon } from "./ToolIcon";

interface Props {
  open: boolean;
  onClose: () => void;
  messages: ChatMessage[];
  tools: ToolSpec[];
  onToggleTool: (name: string, enabled: boolean) => void;
  onPreviewImage: (img: FileAttachment) => void;
}

type PanelTab = "timeline" | "tools" | "files";

export function InspectorPanel({
  open,
  onClose,
  messages,
  tools,
  onToggleTool,
  onPreviewImage,
}: Props) {
  const [tab, setTab] = useState<PanelTab>("timeline");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const toolTurns = useMemo(() => {
    const out: { question: string; calls: ToolCallRecord[] }[] = [];
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      if (m.role === "assistant" && m.tool_calls && m.tool_calls.length > 0) {
        const prev = messages[i - 1];
        const q = prev && prev.role === "user" ? prev.content.replace(/\s+/g, " ").slice(0, 44) : "요청";
        out.push({ question: q || "요청", calls: m.tool_calls });
      }
    }
    return out.reverse();
  }, [messages]);

  const chatFiles = useMemo(() => {
    const seen = new Set<string>();
    const list: FileAttachment[] = [];
    for (const m of [...messages].reverse()) {
      if (m.role === "assistant" && m.status === "streaming") continue;
      for (const att of m.attachments || []) {
        if (!seen.has(att.id)) {
          seen.add(att.id);
          list.push(att);
        }
      }
    }
    return list;
  }, [messages]);

  const groupedTools = useMemo(() => {
    const map = new Map<string, { label: string; items: ToolSpec[] }>();
    for (const t of tools) {
      const entry = map.get(t.category) || { label: t.category_label, items: [] };
      entry.items.push(t);
      map.set(t.category, entry);
    }
    return Array.from(map.entries());
  }, [tools]);

  if (!open) return null;

  return (
    <aside className="w-[312px] shrink-0 h-full flex flex-col bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] z-40 max-xl:fixed max-xl:inset-y-0 max-xl:right-0 max-xl:shadow-2xl">
      <header data-mac-drag="true" className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-subtle)] select-none">
        <span className="text-xs font-semibold tracking-tight text-[var(--text-primary)]">작업 상태</span>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition cursor-pointer"
          title="패널 닫기"
        >
          <X className="w-4 h-4" />
        </button>
      </header>

      {/* Tabs */}
      <div className="grid grid-cols-3 gap-1 p-2 border-b border-[var(--border-subtle)]">
        {[
          { id: "timeline" as PanelTab, label: "도구 기록", icon: Activity },
          { id: "tools" as PanelTab, label: "도구 스위치", icon: SlidersHorizontal },
          { id: "files" as PanelTab, label: `파일 (${chatFiles.length})`, icon: FolderOpen },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex items-center justify-center gap-1 py-1.5 rounded-full text-[11.5px] font-medium transition cursor-pointer ${
                active
                  ? "bg-[var(--bg-elevated)] text-[var(--accent)] shadow-2xs border border-[var(--border-subtle)]"
                  : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
        {tab === "timeline" && (
          <>
            {toolTurns.length === 0 ? (
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 text-center text-[var(--text-muted)]">
                이 대화에서 아직 사용한 도구가 없습니다.
              </div>
            ) : (
              toolTurns.map((turn, idx) => (
                <div
                  key={idx}
                  className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 space-y-2"
                >
                  <div className="text-[11px] font-medium text-[var(--text-muted)] truncate">
                    {turn.question}
                  </div>
                  <div className="space-y-1.5">
                    {turn.calls.map((c) => {
                      const isExp = expandedId === c.id;
                      const arg = summarizeToolArgs(c.arguments);
                      return (
                        <div key={c.id} className="rounded-xl border border-[var(--border-subtle)]/80 overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExp ? null : c.id)}
                            className="w-full flex items-start gap-2 p-2 text-left hover:bg-[var(--bg-hover)] transition cursor-pointer"
                          >
                            <span className="mt-0.5 text-[var(--accent)] shrink-0">
                              <ToolIcon name={c.icon} className="w-3.5 h-3.5" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1">
                                <span className="font-semibold text-[var(--text-primary)] truncate">
                                  {c.label || c.name}
                                </span>
                                <span className="ml-auto shrink-0 text-[10.5px] tabular-nums">
                                  {c.status === "running" ? (
                                    <Loader2 className="w-3 h-3 animate-spin text-[var(--accent)]" />
                                  ) : c.status === "error" ? (
                                    <AlertCircle className="w-3 h-3 text-red-500" />
                                  ) : (
                                    <span className="text-emerald-700 dark:text-emerald-400">
                                      ✓ {formatDuration(c.duration)}
                                    </span>
                                  )}
                                </span>
                              </div>
                              {c.status === "running" && c.progress_text ? (
                                <div className="text-[11px] text-[var(--accent)] mt-0.5">{c.progress_text}</div>
                              ) : arg ? (
                                <div className="text-[11px] text-[var(--text-muted)] line-clamp-2 mt-0.5">{arg}</div>
                              ) : null}
                            </div>
                            {isExp ? (
                              <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 mt-0.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 mt-0.5" />
                            )}
                          </button>
                          {isExp && (
                            <div className="px-2.5 pb-2.5 pt-1 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 space-y-1.5">
                              <pre className="text-[10.5px] font-mono whitespace-pre-wrap break-all text-[var(--text-secondary)]">
                                {JSON.stringify(c.arguments || {}, null, 2)}
                              </pre>
                              {c.result && (
                                <pre className="text-[10.5px] font-mono whitespace-pre-wrap break-words max-h-40 overflow-y-auto p-1.5 rounded-lg bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
                                  {c.result}
                                </pre>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </>
        )}

        {tab === "tools" && (
          <div className="space-y-3">
            <div className="text-[11px] text-[var(--text-muted)] px-1">
              필요한 도구만 켜 두면 로컬 8B 모델의 도구 선택 정확도와 응답 속도가 더 높아집니다.
            </div>
            {groupedTools.map(([cat, group]) => (
              <div
                key={cat}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 space-y-1"
              >
                <div className="px-1.5 pb-1 text-[11px] font-semibold text-[var(--text-muted)]">
                  {group.label}
                </div>
                {group.items.map((t) => (
                  <label
                    key={t.name}
                    className="flex items-center justify-between gap-2 px-1.5 py-1.5 rounded-xl hover:bg-[var(--bg-hover)] cursor-pointer transition"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <ToolIcon name={t.icon} className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                      <span className="truncate text-[var(--text-primary)]">{t.label}</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={t.enabled}
                      onClick={() => onToggleTool(t.name, !t.enabled)}
                      className={`relative w-8 h-4.5 rounded-full transition shrink-0 cursor-pointer ${
                        t.enabled ? "bg-[var(--accent)]" : "bg-[var(--border-strong)]/60"
                      }`}
                    >
                      <span
                        className={`block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform ${
                          t.enabled ? "translate-x-4" : "translate-x-0.5"
                        }`}
                      />
                    </button>
                  </label>
                ))}
              </div>
            ))}
          </div>
        )}

        {tab === "files" && (
          <>
            {chatFiles.length === 0 ? (
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 text-center text-[var(--text-muted)]">
                이 대화에서 생성되거나 첨부된 파일이 없습니다.
              </div>
            ) : (
              <div className="space-y-2.5">
                {chatFiles.map((f) =>
                  f.kind === "image" ? (
                    <div
                      key={f.id}
                      className="rounded-2xl overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-elevated)]"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={resolveFileUrl(f.url)}
                        alt={f.filename}
                        onClick={() => onPreviewImage(f)}
                        className="w-full max-h-44 object-cover cursor-zoom-in"
                      />
                      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                        <span className="truncate text-[11px] text-[var(--text-secondary)]">{f.filename}</span>
                        <a
                          href={resolveFileUrl(f.url, true)}
                          download={f.filename}
                          className="p-1 rounded-full hover:bg-[var(--bg-hover)] text-[var(--accent)]"
                          title="다운로드"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  ) : (
                    <a
                      key={f.id}
                      href={resolveFileUrl(f.url, true)}
                      download={f.filename}
                      className="flex items-center gap-2.5 p-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] transition"
                    >
                      <FileText className="w-4 h-4 text-[var(--accent)] shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-[var(--text-primary)]">{f.filename}</div>
                        <div className="text-[10.5px] text-[var(--text-muted)]">{formatBytes(f.size)}</div>
                      </div>
                      <Download className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                    </a>
                  )
                )}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
