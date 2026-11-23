"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  CalendarPlus,
  CloudSun,
  Image as ImageIcon,
  Layers,
  Presentation,
  Sparkles,
} from "lucide-react";
import type { ChatMessage, FileAttachment } from "@/lib/types";
import { MessageItem } from "./MessageItem";

interface Props {
  messages: ChatMessage[];
  streamingMsgId: string | null;
  elapsedSec: number;
  streamPhase: string;
  compactedSummary: string;
  onQuickPrompt: (prompt: string) => void;
  onRegenerate: (messageId: string) => void;
  onEditResend: (messageId: string, newContent: string) => void;
  onDeleteMessage: (messageId: string) => void;
  onPreviewImage: (img: FileAttachment) => void;
}

const STARTERS = [
  {
    icon: CloudSun,
    title: "오늘 날씨 · 환율",
    prompt: "서울 오늘 날씨와 3일 예보, 그리고 지금 달러-원 환율 알려줘.",
  },
  {
    icon: CalendarPlus,
    title: "메모 · 캘린더 등록",
    prompt: "내일 오후 3시에 '마트 장보기 및 할인 품목 확인'을 캘린더에 등록하고, 준비물 목록을 개인 메모로 저장해 줘.",
  },
  {
    icon: ImageIcon,
    title: "FLUX 이미지 생성",
    prompt: "햇살이 비치는 아늑한 미니멀리스트 서재 풍경을 수채화 스타일 가로 비율로 그려줘.",
  },
  {
    icon: Presentation,
    title: "문서 · PPT 제작",
    prompt: "로컬 AI 어시스턴트 활용법을 주제로 깔끔한 5장짜리 PPT 발표 자료를 만들어 줘.",
  },
];

export function ChatArea({
  messages,
  streamingMsgId,
  elapsedSec,
  streamPhase,
  compactedSummary,
  onQuickPrompt,
  onRegenerate,
  onEditResend,
  onDeleteMessage,
  onPreviewImage,
}: Props) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);

  const scrollToBottom = (smooth = true) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  };

  useEffect(() => {
    if (atBottom) scrollToBottom(false);
  }, [messages, atBottom]);

  const handleScroll = () => {
    const el = scrollerRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    setAtBottom(near);
  };

  if (messages.length === 0) {
    return (
      <div className="flex-1 overflow-y-auto flex flex-col items-center justify-center px-6 py-10">
        <div className="max-w-2xl w-full space-y-7 text-center">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-3xl bg-[var(--accent-soft)] text-[var(--accent)] shadow-xs">
            <Sparkles className="w-7 h-7" />
          </div>

          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight">무엇을 도와드릴까요?</h1>
            <p className="text-sm text-[var(--text-muted)]">
              로컬 Gemma 4 MLX · FLUX.2 이미지 생성 · 문서 제작 · 개인 메모 · 캘린더 할 일 도구가 연결되어 있습니다.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-left">
            {STARTERS.map((s) => {
              const Icon = s.icon;
              return (
                <button
                  key={s.title}
                  type="button"
                  onClick={() => onQuickPrompt(s.prompt)}
                  className="group p-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] hover:border-[var(--accent)]/40 transition cursor-pointer flex items-start gap-3 shadow-2xs"
                >
                  <div className="w-9 h-9 rounded-xl bg-[var(--bg-surface)] text-[var(--accent)] flex items-center justify-center shrink-0 group-hover:scale-105 transition">
                    <Icon className="w-4.5 h-4.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[var(--text-primary)]">{s.title}</div>
                    <div className="text-xs text-[var(--text-muted)] mt-1 line-clamp-2 leading-relaxed">
                      {s.prompt}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex-1 overflow-hidden flex flex-col">
      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-4 py-6"
      >
        <div className="max-w-3xl mx-auto space-y-6 pb-8">
          {compactedSummary && (
            <details className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 px-4 py-2.5 text-xs text-[var(--text-muted)]">
              <summary className="flex items-center gap-2 font-medium cursor-pointer select-none">
                <Layers className="w-3.5 h-3.5 text-[var(--accent)]" />
                이전 대화가 컨텍스트 압축으로 요약되어 반영 중입니다 (펼쳐서 보기)
              </summary>
              <div className="mt-2 pt-2 border-t border-[var(--border-subtle)] whitespace-pre-wrap leading-relaxed text-[var(--text-secondary)]">
                {compactedSummary}
              </div>
            </details>
          )}

          {messages.map((m) => (
            <MessageItem
              key={m.id}
              message={m}
              isStreaming={m.id === streamingMsgId}
              elapsedSec={m.id === streamingMsgId ? elapsedSec : 0}
              streamPhase={m.id === streamingMsgId ? streamPhase : ""}
              onRegenerate={m.role === "assistant" && !streamingMsgId ? onRegenerate : undefined}
              onEditResend={m.role === "user" && !streamingMsgId ? onEditResend : undefined}
              onDelete={!streamingMsgId ? onDeleteMessage : undefined}
              onPreviewImage={onPreviewImage}
            />
          ))}
        </div>
      </div>

      {!atBottom && (
        <button
          type="button"
          onClick={() => scrollToBottom(true)}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/95 backdrop-blur-md text-xs font-medium shadow-md hover:bg-[var(--bg-hover)] transition cursor-pointer"
        >
          <ArrowDown className="w-3.5 h-3.5" />
          맨 아래로
        </button>
      )}
    </div>
  );
}
