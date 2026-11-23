"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Brain,
  ChevronDown,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Square,
  Wrench,
  X,
} from "lucide-react";
import type { AppSettings, FileAttachment, OllamaModel } from "@/lib/types";
import { api } from "@/lib/api";
import { formatBytes, formatNumber } from "@/lib/utils";

interface Props {
  models: OllamaModel[];
  selectedModel: string;
  onSelectModel: (model: string) => void;
  thinkEnabled: boolean;
  onToggleThink: () => void;
  useTools: boolean;
  onToggleTools: () => void;
  activeToolCount: number;
  isStreaming: boolean;
  onSend: (text: string, files: FileAttachment[]) => void;
  onStop: () => void;
  onCompact: () => Promise<void>;
  compacting: boolean;
  usedTokens: number;
  settings: AppSettings | null;
  hasCompactedSummary: boolean;
  chatId: string | null;
}

function MiniRing({ pct, warn }: { pct: number; warn: boolean }) {
  const r = 6;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, pct));
  const stroke = warn ? "#e37400" : "var(--accent)";
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r={r} fill="none" stroke="rgba(127,127,127,0.28)" strokeWidth="2.2" />
      <circle
        cx="8"
        cy="8"
        r={r}
        fill="none"
        stroke={stroke}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeDasharray={`${(c * clamped) / 100} ${c}`}
        transform="rotate(-90 8 8)"
      />
    </svg>
  );
}

export function Composer({
  models,
  selectedModel,
  onSelectModel,
  thinkEnabled,
  onToggleThink,
  useTools,
  onToggleTools,
  activeToolCount,
  isStreaming,
  onSend,
  onStop,
  onCompact,
  compacting,
  usedTokens,
  settings,
  hasCompactedSummary,
  chatId,
}: Props) {
  const [text, setText] = useState("");
  const [pendingFiles, setPendingFiles] = useState<FileAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [ctxOpen, setCtxOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const ctxRef = useRef<HTMLDivElement>(null);
  const modelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (ctxRef.current && !ctxRef.current.contains(e.target as Node)) setCtxOpen(false);
      if (modelRef.current && !modelRef.current.contains(e.target as Node)) setModelOpen(false);
    };
    window.addEventListener("mousedown", onClickOutside);
    return () => window.removeEventListener("mousedown", onClickOutside);
  }, []);

  const numCtx = settings?.num_ctx || 16384;
  const compactAt = settings?.compact_at || 12000;
  const pct = Math.min(100, Math.round((usedTokens / numCtx) * 100));
  const warn = settings?.auto_compact ? usedTokens >= compactAt * 0.85 : pct >= 70;

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploading(true);
    try {
      const uploaded: FileAttachment[] = [];
      for (const f of Array.from(fileList)) {
        const rec = await api.uploadFile(f, chatId || undefined);
        uploaded.push(rec);
      }
      setPendingFiles((prev) => [...prev, ...uploaded]);
    } catch (e) {
      alert(`파일 업로드 실패: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const submit = async () => {
    const trimmed = text.trim();
    if (!trimmed && pendingFiles.length === 0) return;
    if (isStreaming) return;

    if (trimmed === "/compact") {
      setText("");
      await onCompact();
      return;
    }

    onSend(trimmed, pendingFiles);
    setText("");
    setPendingFiles([]);
    if (textareaRef.current) textareaRef.current.style.height = "auto";
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div className="w-full max-w-3xl mx-auto px-4 pb-4 pt-1">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        className={`relative rounded-[26px] border bg-[var(--bg-elevated)] transition-all duration-200 ${
          dragging
            ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/25"
            : "border-[var(--border-subtle)] focus-within:border-[var(--border-strong)]"
        }`}
        style={{ boxShadow: "var(--shadow-composer)" }}
      >
        {/* Attached pending file chips */}
        {pendingFiles.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-4 pt-3">
            {pendingFiles.map((f) => (
              <span
                key={f.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-2.5 pr-1.5 py-1 text-xs text-[var(--text-secondary)]"
              >
                {f.kind === "image" ? (
                  <ImageIcon className="w-3.5 h-3.5 text-[var(--accent)]" />
                ) : (
                  <FileText className="w-3.5 h-3.5 text-[var(--accent)]" />
                )}
                <span className="truncate max-w-[160px]">{f.filename}</span>
                <span className="text-[10.5px] text-[var(--text-muted)]">({formatBytes(f.size)})</span>
                <button
                  type="button"
                  onClick={() => setPendingFiles((prev) => prev.filter((x) => x.id !== f.id))}
                  className="p-0.5 rounded-full hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Textarea */}
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          rows={1}
          placeholder="메시지를 입력하세요… (Enter 전송 · Shift+Enter 줄바꿈 · /compact 컨텍스트 압축)"
          className="w-full resize-none bg-transparent px-5 pt-3.5 pb-2 text-[0.95rem] leading-relaxed outline-none text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
        />

        {/* Bottom Action Toolbar */}
        <div className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-0.5 flex-wrap">
          <div className="flex items-center gap-1">
            {/* Upload button */}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => handleFiles(e.target.files)}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="inline-flex items-center justify-center w-8 h-8 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
              title="파일 첨부 (PDF, Word, Excel, 코드, 이미지)"
            >
              {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paperclip className="w-4 h-4" />}
            </button>

            {/* Thinking toggle with hover explanation tooltip */}
            <div className="relative group/think">
              <button
                type="button"
                onClick={onToggleThink}
                className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full text-xs font-medium transition cursor-pointer ${
                  thinkEnabled
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                }`}
                aria-describedby="think-tooltip"
              >
                <Brain className="w-3.5 h-3.5" />
                <span>추론</span>
              </button>

              <div
                id="think-tooltip"
                role="tooltip"
                className="pointer-events-none opacity-0 translate-y-1 group-hover/think:opacity-100 group-hover/think:translate-y-0 group-focus-within/think:opacity-100 group-focus-within/think:translate-y-0 transition-all duration-150 absolute left-0 bottom-10 z-50 w-64 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-left"
                style={{ boxShadow: "var(--shadow-popover)" }}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-bold text-[var(--text-primary)]">추론 모드 (Thinking)</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${
                      thinkEnabled
                        ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "bg-[var(--bg-surface)] text-[var(--text-muted)]"
                    }`}
                  >
                    {thinkEnabled ? "켜짐" : "꺼짐"}
                  </span>
                </div>
                <p className="text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                  답변 전에 AI가 스스로 단계별로 생각하고 검증합니다. 복잡한 질문·코딩·도구 활용 시 정확도가 높아지며, 끄면 더 빠르게 바로 답변합니다.
                </p>
              </div>
            </div>

            {/* Tools toggle */}
            <button
              type="button"
              onClick={onToggleTools}
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full text-xs font-medium transition cursor-pointer ${
                useTools
                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
              }`}
              title="AI 도구 호출 ON/OFF"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>도구 {useTools ? activeToolCount : "꺼짐"}</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Model selector */}
            <div ref={modelRef} className="relative">
              <button
                type="button"
                onClick={() => setModelOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
                title="설치된 로컬 Ollama 모델 선택"
              >
                <span className="max-w-[145px] truncate font-mono text-[11.5px]">{selectedModel}</span>
                <ChevronDown className="w-3.5 h-3.5 opacity-65" />
              </button>

              {modelOpen && (
                <div
                  className="absolute right-0 bottom-10 z-40 w-64 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1.5"
                  style={{ boxShadow: "var(--shadow-popover)" }}
                >
                  <div className="px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-muted)]">
                    설치된 로컬 모델 (추가 다운로드 없음)
                  </div>
                  {models.length === 0 ? (
                    <div className="px-2.5 py-2 text-xs text-[var(--text-muted)]">Ollama 모델을 찾을 수 없습니다.</div>
                  ) : (
                    models.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          onSelectModel(m.id);
                          setModelOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-xs transition cursor-pointer ${
                          m.id === selectedModel
                            ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                            : "hover:bg-[var(--bg-hover)] text-[var(--text-primary)]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate font-mono text-[12px]">{m.id}</div>
                          <div className="text-[10.5px] opacity-70">
                            {m.parameter_size || ""} {m.quantization ? `· ${m.quantization}` : ""}
                          </div>
                        </div>
                        <span className="text-[10.5px] opacity-65 shrink-0">{formatBytes(m.size)}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Context Ring + Popover */}
            <div ref={ctxRef} className="relative">
              <button
                type="button"
                onClick={() => setCtxOpen((v) => !v)}
                className={`inline-flex items-center gap-1 h-8 px-2 rounded-full text-xs font-medium tabular-nums hover:bg-[var(--bg-hover)] transition cursor-pointer ${
                  warn ? "text-amber-600 dark:text-amber-400" : "text-[var(--text-muted)]"
                }`}
                title={`컨텍스트 ${formatNumber(usedTokens)} / ${formatNumber(numCtx)} 토큰`}
              >
                <MiniRing pct={pct} warn={warn} />
                <span>{pct}%</span>
              </button>

              {ctxOpen && (
                <div
                  className="absolute right-0 bottom-10 z-40 w-72 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 text-xs"
                  style={{ boxShadow: "var(--shadow-popover)" }}
                >
                  <div className="font-semibold uppercase tracking-wide text-[11px] text-[var(--text-muted)] mb-2">
                    컨텍스트 사용량
                  </div>
                  <div className="flex items-baseline justify-between mb-1.5">
                    <span className="text-lg font-bold tabular-nums">{pct}%</span>
                    <span className="text-[var(--text-muted)] tabular-nums">
                      {formatNumber(usedTokens)} / {formatNumber(numCtx)} 토큰
                    </span>
                  </div>
                  <div className="relative h-1.5 rounded-full bg-[var(--border-subtle)] mb-2">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, pct)}%`,
                        background: warn ? "#e37400" : "var(--accent)",
                      }}
                    />
                    {settings?.auto_compact && (
                      <div
                        className="absolute -top-1 -bottom-1 w-0.5 bg-amber-500 rounded-full"
                        style={{ left: `${Math.min(100, (compactAt / numCtx) * 100)}%` }}
                        title={`자동 압축 기준: ${formatNumber(compactAt)} 토큰`}
                      />
                    )}
                  </div>
                  {hasCompactedSummary && (
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-400 mb-1.5">
                      이전 대화가 요약 압축되어 컨텍스트에 반영 중입니다.
                    </div>
                  )}
                  <div className="text-[11px] text-[var(--text-muted)] mb-3">
                    {settings?.auto_compact
                      ? `${formatNumber(compactAt)} 토큰 초과 시 오래된 대화를 자동 요약합니다.`
                      : "자동 압축이 꺼져 있습니다."}
                  </div>
                  <button
                    type="button"
                    disabled={!chatId || isStreaming || compacting}
                    onClick={async () => {
                      await onCompact();
                      setCtxOpen(false);
                    }}
                    className="w-full py-1.5 px-3 rounded-full border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] disabled:opacity-45 font-medium transition cursor-pointer"
                  >
                    {compacting ? "요약 압축 중…" : "지금 압축하기 (/compact)"}
                  </button>
                </div>
              )}
            </div>

            {/* Send / Stop button */}
            {isStreaming ? (
              <button
                type="button"
                onClick={onStop}
                className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-red-600 hover:bg-red-700 text-white transition cursor-pointer shadow-sm"
                title="응답 중지"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={submit}
                disabled={!text.trim() && pendingFiles.length === 0}
                className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] disabled:opacity-35 disabled:cursor-not-allowed hover:scale-[1.04] active:scale-95 transition cursor-pointer shadow-sm"
                title="전송"
              >
                <ArrowUp className="w-4.5 h-4.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
