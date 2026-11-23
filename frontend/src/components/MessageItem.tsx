"use client";

import React, { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import {
  AlertCircle,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Pencil,
  Presentation,
  RotateCcw,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { ChatMessage, FileAttachment, ToolCallRecord } from "@/lib/types";
import { resolveFileUrl } from "@/lib/api";
import { preprocessMarkdown, remarkCjkMarkdown } from "@/lib/markdown";
import { formatBytes, formatDuration, summarizeToolArgs } from "@/lib/utils";
import { ToolIcon } from "./ToolIcon";

interface Props {
  message: ChatMessage;
  isStreaming?: boolean;
  elapsedSec?: number;
  streamPhase?: string;
  onRegenerate?: (messageId: string) => void;
  onEditResend?: (messageId: string, newContent: string) => void;
  onDelete?: (messageId: string) => void;
  onPreviewImage?: (img: FileAttachment) => void;
}

function CodeBlock({ children, className }: { children?: React.ReactNode; className?: string }) {
  const [copied, setCopied] = useState(false);
  const lang = /language-([\w-]+)/.exec(className || "")?.[1] || "code";

  const extractText = (node: React.ReactNode): string => {
    if (typeof node === "string") return node;
    if (typeof node === "number") return String(node);
    if (Array.isArray(node)) return node.map(extractText).join("");
    if (React.isValidElement(node)) {
      return extractText((node.props as { children?: React.ReactNode }).children);
    }
    return "";
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(extractText(children));
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-code)]">
      <div className="flex items-center justify-between px-3.5 py-1.5 border-b border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
        <span className="font-mono uppercase tracking-wide text-[11px]">{lang}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] transition cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? "복사됨" : "복사"}</span>
        </button>
      </div>
      <pre>
        <code className={className}>{children}</code>
      </pre>
    </div>
  );
}

/** Single expandable tool detail row shown INSIDE the Claude-style process drawer */
function ToolDetailRow({ tc }: { tc: ToolCallRecord }) {
  const [open, setOpen] = useState(false);
  const argPreview = summarizeToolArgs(tc.arguments);

  return (
    <div className="rounded-xl border border-[var(--border-subtle)]/80 bg-[var(--bg-canvas)]/70 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2 px-2.5 py-2 text-left text-xs hover:bg-[var(--bg-hover)] transition cursor-pointer"
      >
        <span className="flex items-center justify-center w-5 h-5 rounded-md bg-[var(--bg-surface)] text-[var(--accent)] shrink-0">
          <ToolIcon name={tc.icon} className="w-3 h-3" />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-[var(--text-primary)]">{tc.label || tc.name}</span>
            {argPreview && (
              <span className="truncate text-[var(--text-muted)] font-normal">— {argPreview}</span>
            )}
          </div>
          {tc.status === "running" && tc.progress_text && (
            <div className="text-[11px] text-[var(--accent)] mt-0.5">{tc.progress_text}</div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 text-[11px] tabular-nums">
          {tc.status === "running" ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
          ) : tc.status === "error" ? (
            <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
              <AlertCircle className="w-3.5 h-3.5" />
              오류
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
              <Check className="w-3.5 h-3.5" />
              {formatDuration(tc.duration)}
            </span>
          )}
          {open ? (
            <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)]" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />
          )}
        </div>
      </button>

      {open && (
        <div className="border-t border-[var(--border-subtle)] px-3 py-2 space-y-2 bg-[var(--bg-surface)]/45 text-xs">
          <div>
            <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-1">
              입력 파라미터
            </div>
            <pre className="p-2 rounded-lg bg-[var(--bg-canvas)] text-[11px] overflow-x-auto font-mono whitespace-pre-wrap">
              {JSON.stringify(tc.arguments || {}, null, 2)}
            </pre>
          </div>
          {tc.result && (
            <div>
              <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-1">
                실행 결과
              </div>
              <pre className="p-2 rounded-lg bg-[var(--bg-canvas)] text-[11px] max-h-52 overflow-auto font-mono whitespace-pre-wrap">
                {tc.result}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function FileCard({ att }: { att: FileAttachment }) {
  const lower = att.filename.toLowerCase();
  const isPdf = lower.endsWith(".pdf");
  const Icon = lower.endsWith(".pptx")
    ? Presentation
    : lower.endsWith(".xlsx")
    ? FileSpreadsheet
    : FileText;

  return (
    <a
      href={resolveFileUrl(att.url, true)}
      download={att.filename}
      className="group inline-flex items-center gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] px-3.5 py-2.5 max-w-sm transition"
    >
      <div
        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
          isPdf
            ? "bg-red-500/12 text-red-600 dark:text-red-400"
            : "bg-[var(--accent-soft)] text-[var(--accent)]"
        }`}
      >
        <Icon className="w-4.5 h-4.5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-xs font-semibold text-[var(--text-primary)] truncate">{att.filename}</div>
        <div className="text-[11px] text-[var(--text-muted)]">
          {isPdf ? "PDF · " : ""}
          {formatBytes(att.size)} · 클릭해 다운로드
        </div>
      </div>
      <Download className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--accent)] shrink-0 transition" />
    </a>
  );
}

export function MessageItem({
  message,
  isStreaming = false,
  elapsedSec = 0,
  streamPhase = "",
  onRegenerate,
  onEditResend,
  onDelete,
  onPreviewImage,
}: Props) {
  const [copied, setCopied] = useState(false);
  const [processOpen, setProcessOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(message.content);

  const isUser = message.role === "user";
  const images = (message.attachments || []).filter((a) => a.kind === "image");
  const files = (message.attachments || []).filter((a) => a.kind !== "image");

  const copyContent = () => {
    navigator.clipboard.writeText(message.content || "");
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  if (isUser) {
    return (
      <div className="group flex flex-col items-end gap-1.5">
        {images.length > 0 && (
          <div className="flex flex-wrap justify-end gap-2 max-w-[80%]">
            {images.map((img) => (
              <button
                key={img.id}
                type="button"
                onClick={() => onPreviewImage?.(img)}
                className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] cursor-pointer"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={resolveFileUrl(img.url)}
                  alt={img.filename}
                  className="max-h-48 max-w-[260px] object-cover hover:scale-[1.02] transition"
                />
              </button>
            ))}
          </div>
        )}

        {files.length > 0 && (
          <div className="flex flex-wrap justify-end gap-1.5 max-w-[85%]">
            {files.map((f) => (
              <span
                key={f.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs text-[var(--text-secondary)]"
              >
                <FileText className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span className="truncate max-w-[200px]">{f.filename}</span>
              </span>
            ))}
          </div>
        )}

        {editing ? (
          <div className="w-full max-w-2xl rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3 shadow-sm">
            <textarea
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              rows={3}
              className="w-full resize-none bg-transparent text-sm outline-none text-[var(--text-primary)]"
              autoFocus
            />
            <div className="flex justify-end gap-2 mt-2">
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setEditText(message.content);
                }}
                className="px-3 py-1 rounded-full text-xs text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => {
                  if (editText.trim()) {
                    onEditResend?.(message.id, editText.trim());
                    setEditing(false);
                  }
                }}
                className="px-3.5 py-1 rounded-full text-xs font-medium bg-[var(--accent)] text-[var(--accent-fg)] cursor-pointer"
              >
                수정 후 재전송
              </button>
            </div>
          </div>
        ) : (
          <div className="max-w-[82%] rounded-[22px] rounded-tr-[6px] bg-[var(--bg-user-bubble)] px-4 py-2.5 text-[0.95rem] leading-relaxed whitespace-pre-wrap text-[var(--text-primary)] transition hover:shadow-sm">
            {message.content}
          </div>
        )}

        {!editing && (
          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity pr-1">
            <button
              type="button"
              onClick={copyContent}
              className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
              title="복사"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
            {onEditResend && (
              <button
                type="button"
                onClick={() => {
                  setEditText(message.content);
                  setEditing(true);
                }}
                className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
                title="수정 후 다시 질문"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => onDelete(message.id)}
                className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-red-600 hover:bg-[var(--bg-hover)] transition cursor-pointer"
                title="삭제"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  // ── Assistant Message (Claude-style unified collapsible Process + Clean Attachments) ──
  const hasThinking = Boolean(message.thinking && message.thinking.trim());
  const toolCalls = message.tool_calls || [];
  const hasTools = toolCalls.length > 0;
  const runningTool = toolCalls.find((t) => t.status === "running");
  const hasAnyError = toolCalls.some((t) => t.status === "error");
  const showProcessBar = isStreaming || hasThinking || hasTools;
  const hasExpandableDetail = hasThinking || hasTools;

  // Build concise single-line Claude-style status text
  const uniqueToolLabels = Array.from(new Set(toolCalls.map((t) => t.label || t.name)));
  const toolSummary =
    uniqueToolLabels.length === 1
      ? uniqueToolLabels[0]
      : uniqueToolLabels.length > 1
      ? `${uniqueToolLabels[0]} 외 ${uniqueToolLabels.length - 1}개`
      : "";

  let processHeadline = "";
  if (isStreaming) {
    if (runningTool) {
      processHeadline = runningTool.progress_text || `${runningTool.label || runningTool.name} 실행 중…`;
    } else if (message.content) {
      processHeadline = hasTools ? `${toolSummary} 완료 · 답변 작성 중…` : "답변 작성 중…";
    } else if (streamPhase === "thinking" || hasThinking) {
      processHeadline = "생각 중…";
    } else if (elapsedSec >= 6) {
      processHeadline = "모델 로딩 / 자료 읽는 중…";
    } else {
      processHeadline = "생각 중…";
    }
  } else {
    if (hasTools && hasThinking) {
      processHeadline = `생각 과정 · 도구 ${toolCalls.length}개 사용 (${toolSummary})`;
    } else if (hasTools) {
      processHeadline = `도구 ${toolCalls.length}개 사용 (${toolSummary})`;
    } else if (hasThinking) {
      processHeadline = "생각 과정";
    }
  }

  const runningProgressPct =
    runningTool && typeof runningTool.progress === "number"
      ? Math.max(8, Math.min(100, Math.round(runningTool.progress * 100)))
      : null;

  // Document creation still in progress or assistant hasn't finished streaming yet
  const isDocToolRunning = toolCalls.some(
    (t) =>
      t.status === "running" &&
      ["create_presentation", "create_word_document", "create_spreadsheet", "create_pdf_document"].includes(t.name)
  );
  const showDocPendingBanner = isStreaming && (isDocToolRunning || files.length > 0);
  const showFinalFileCards = !isStreaming && files.length > 0;

  return (
    <div className="group flex flex-col gap-2.5">
      {/* Unified Claude-style Collapsible Thinking & Tool Activity Row */}
      {showProcessBar && (
        <div className="flex flex-col">
          <button
            type="button"
            disabled={!hasExpandableDetail}
            onClick={() => hasExpandableDetail && setProcessOpen((v) => !v)}
            className={`self-start max-w-full inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs transition ${
              hasExpandableDetail
                ? "hover:bg-[var(--bg-hover)] cursor-pointer"
                : "cursor-default"
            }`}
          >
            {isStreaming ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)] shrink-0" />
            ) : hasAnyError ? (
              <AlertCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
            )}

            <span
              className={`truncate ${
                isStreaming
                  ? "thinking-shimmer font-semibold"
                  : "text-[var(--text-muted)] font-medium"
              }`}
            >
              {processHeadline}
            </span>

            {isStreaming && elapsedSec > 0 && (
              <span className="text-[11px] text-[var(--text-muted)] tabular-nums shrink-0">
                {elapsedSec}초
              </span>
            )}

            {!isStreaming && message.usage?.wall_duration_s ? (
              <span className="text-[11px] text-[var(--text-muted)]/75 tabular-nums shrink-0">
                · {formatDuration(message.usage.wall_duration_s)}
              </span>
            ) : null}

            {hasExpandableDetail && (
              <span className="text-[var(--text-muted)] shrink-0">
                {processOpen ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
              </span>
            )}
          </button>

          {/* Thin live progress bar for multi-step tools like FLUX image generation */}
          {isStreaming && runningProgressPct !== null && runningProgressPct < 100 && (
            <div className="mt-1 ml-2.5 w-60 max-w-full h-1 rounded-full bg-[var(--border-subtle)] overflow-hidden">
              <div
                className="h-full bg-[var(--accent)] transition-all duration-300"
                style={{ width: `${runningProgressPct}%` }}
              />
            </div>
          )}

          {/* Expanded Claude-style Process Breakdown (Thinking + Tool Steps) */}
          {processOpen && hasExpandableDetail && (
            <div className="mt-1.5 ml-2 pl-3.5 border-l-2 border-[var(--border-subtle)] space-y-2.5 py-1">
              {hasThinking && (
                <div className="rounded-xl border border-[var(--border-subtle)]/80 bg-[var(--bg-surface)]/55 p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-muted)]">
                    <Brain className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>추론 과정</span>
                  </div>
                  <div className="text-xs leading-relaxed text-[var(--text-muted)] whitespace-pre-wrap max-h-64 overflow-y-auto font-mono">
                    {message.thinking}
                  </div>
                </div>
              )}

              {hasTools && (
                <div className="space-y-1.5">
                  {toolCalls.map((tc) => (
                    <ToolDetailRow key={tc.id} tc={tc} />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Main Markdown Answer */}
      {message.content ? (
        <div className="markdown-prose">
          <ReactMarkdown
            remarkPlugins={[remarkGfm, remarkMath, remarkCjkMarkdown]}
            rehypePlugins={[rehypeKatex, rehypeHighlight]}
            components={{
              pre({ children }) {
                return <>{children}</>;
              },
              code({ className, children, ...props }) {
                const isBlock = Boolean(className) || String(children).includes("\n");
                if (isBlock) {
                  return <CodeBlock className={className}>{children}</CodeBlock>;
                }
                return (
                  <code className={className} {...props}>
                    {children}
                  </code>
                );
              },
              a({ href, children, ...props }) {
                const isLocalFile = href && href.includes("/api/files/");
                const fixedHref = isLocalFile ? resolveFileUrl(href, true) : href;
                return (
                  <a
                    href={fixedHref}
                    target={isLocalFile ? undefined : "_blank"}
                    rel={isLocalFile ? undefined : "noopener noreferrer"}
                    download={isLocalFile ? "" : undefined}
                    {...props}
                  >
                    {children}
                  </a>
                );
              },
            }}
          >
            {preprocessMarkdown(message.content)}
          </ReactMarkdown>
        </div>
      ) : null}

      {/* Generated Images (shown once written & attached; download button enabled after completion) */}
      {images.length > 0 && (
        <div className="flex flex-wrap gap-3 my-1">
          {images.map((img) => (
            <div
              key={img.id}
              className="group/img relative overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] max-w-md shadow-sm"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={resolveFileUrl(img.url)}
                alt={img.filename}
                onClick={() => onPreviewImage?.(img)}
                className="block max-h-[420px] w-auto object-contain cursor-zoom-in transition duration-200 group-hover/img:scale-[1.01]"
              />
              <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-[var(--text-muted)] bg-[var(--bg-surface)]/90 border-t border-[var(--border-subtle)]">
                <span className="truncate">{img.prompt || img.filename}</span>
                {!isStreaming && (
                  <a
                    href={resolveFileUrl(img.url, true)}
                    download={img.filename}
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--bg-hover)] shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    저장
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Document Preparation Notice while streaming (prevents premature download button) */}
      {showDocPendingBanner && (
        <div className="inline-flex items-center gap-2 self-start rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 px-3.5 py-2 text-xs text-[var(--text-muted)]">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)] shrink-0" />
          <span>
            {isDocToolRunning
              ? "문서 파일을 생성하고 있습니다…"
              : "파일 저장 완료 · 답변 마무리 후 다운로드 버튼이 표시됩니다…"}
          </span>
        </div>
      )}

      {/* Final Downloadable Document Cards — ONLY rendered after full response & file write complete */}
      {showFinalFileCards && (
        <div className="flex flex-wrap gap-2 mt-1">
          {files.map((f) => (
            <FileCard key={f.id} att={f} />
          ))}
        </div>
      )}

      {/* Empty completed warning */}
      {!isStreaming && !message.content && images.length === 0 && files.length === 0 && (
        <div className="text-xs text-amber-700 dark:text-amber-300 bg-amber-500/10 rounded-xl px-3 py-2">
          {message.status === "aborted"
            ? "응답 생성이 중지되었습니다."
            : "답변이 비어 종료되었습니다. 다시 생성(↻)을 눌러 시도해 보세요."}
        </div>
      )}

      {/* Footer actions + telemetry */}
      {!isStreaming && (
        <div className="flex items-center flex-wrap gap-1.5 opacity-55 group-hover:opacity-100 focus-within:opacity-100 transition-opacity pt-0.5">
          <button
            type="button"
            onClick={copyContent}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
            title="답변 복사"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? "복사됨" : "복사"}</span>
          </button>
          {onRegenerate && (
            <button
              type="button"
              onClick={() => onRegenerate(message.id)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
              title="다시 생성"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>재생성</span>
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={() => onDelete(message.id)}
              className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-red-600 hover:bg-[var(--bg-hover)] transition cursor-pointer"
              title="메시지 삭제"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}

          {message.usage && (message.usage.tokens_per_sec || message.usage.wall_duration_s) && (
            <span className="ml-auto text-[11px] text-[var(--text-muted)] tabular-nums">
              {message.model}
              {message.usage.tokens_per_sec ? ` · ${message.usage.tokens_per_sec} tok/s` : ""}
              {message.usage.wall_duration_s ? ` · ${formatDuration(message.usage.wall_duration_s)}` : ""}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
