"use client";

import React, { useState } from "react";
import { Brain, Plus, Trash2, X } from "lucide-react";
import type { MemoryItem } from "@/lib/types";
import { api } from "@/lib/api";

interface Props {
  open: boolean;
  onClose: () => void;
  memories: MemoryItem[];
  onRefresh: () => Promise<void>;
}

export function MemoryModal({ open, onClose, memories, onRefresh }: Props) {
  const [content, setContent] = useState("");
  const [category, setCategory] = useState("preference");
  const [adding, setAdding] = useState(false);

  if (!open) return null;

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    setAdding(true);
    try {
      await api.createMemory(content.trim(), category);
      setContent("");
      await onRefresh();
    } finally {
      setAdding(false);
    }
  };

  const remove = async (id: string) => {
    await api.deleteMemory(id);
    await onRefresh();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-2xl overflow-hidden flex flex-col max-h-[82vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Brain className="w-4.5 h-4.5 text-[var(--accent)]" />
            장기 메모리 ({memories.length})
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={add} className="p-4 border-b border-[var(--border-subtle)] flex gap-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs outline-none"
          >
            <option value="preference">선호</option>
            <option value="profile">프로필</option>
            <option value="work">업무</option>
            <option value="general">일반</option>
          </select>
          <input
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="AI가 모든 대화에서 기억할 내용을 입력하세요…"
            className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs outline-none focus:border-[var(--accent)]"
          />
          <button
            type="submit"
            disabled={adding || !content.trim()}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] disabled:opacity-40 text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            추가
          </button>
        </form>

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {memories.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              저장된 메모리가 없습니다. 대화 중 &quot;내가 커피보다 차를 좋아한다고 기억해 줘&quot;라고 말해도 자동 저장됩니다.
            </div>
          ) : (
            memories.map((m) => (
              <div
                key={m.id}
                className="flex items-start gap-2.5 p-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/70"
              >
                <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-[var(--accent-soft)] text-[var(--accent)] shrink-0">
                  {m.category}
                </span>
                <p className="flex-1 text-xs leading-relaxed text-[var(--text-primary)]">{m.content}</p>
                <button
                  type="button"
                  onClick={() => remove(m.id)}
                  className="p-1 rounded-full text-[var(--text-muted)] hover:text-red-600 hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
                  title="삭제"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
