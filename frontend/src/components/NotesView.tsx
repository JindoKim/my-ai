"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Check, Pin, Plus, Search, StickyNote, Tag, Trash2 } from "lucide-react";
import type { NoteItem } from "@/lib/types";
import { api } from "@/lib/api";
import { formatShortDate } from "@/lib/utils";

interface Props {
  notes: NoteItem[];
  onRefresh: () => Promise<void>;
}

export function NotesView({ notes, onRefresh }: Props) {
  const [query, setQuery] = useState("");
  const [selectedTag, setSelectedTag] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(notes[0]?.id || null);

  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const allTags = useMemo(() => {
    const s = new Set<string>();
    for (const n of notes) for (const t of n.tags || []) s.add(t);
    return Array.from(s).sort();
  }, [notes]);

  const filtered = useMemo(() => {
    return notes.filter((n) => {
      if (selectedTag && !(n.tags || []).includes(selectedTag)) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        return (
          n.title.toLowerCase().includes(q) ||
          n.content.toLowerCase().includes(q) ||
          (n.tags || []).some((t) => t.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [notes, query, selectedTag]);

  const activeNote = useMemo(
    () => notes.find((n) => n.id === selectedId) || null,
    [notes, selectedId]
  );

  useEffect(() => {
    if (activeNote) {
      setTitle(activeNote.title);
      setContent(activeNote.content);
      setTagsText((activeNote.tags || []).join(", "));
      setDirty(false);
    }
  }, [activeNote?.id, activeNote?.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps

  const createNew = async () => {
    const res = await api.createNote({ title: "새 메모", content: "", tags: [] });
    await onRefresh();
    setSelectedId(res.note.id);
  };

  const saveCurrent = async () => {
    if (!activeNote) return;
    setSaving(true);
    try {
      const tags = tagsText
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      await api.updateNote(activeNote.id, {
        title: title.trim() || "제목 없는 메모",
        content,
        tags,
      });
      await onRefresh();
      setDirty(false);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 1800);
    } finally {
      setSaving(false);
    }
  };

  const togglePin = async (note: NoteItem) => {
    await api.updateNote(note.id, { pinned: !note.pinned });
    await onRefresh();
  };

  const removeNote = async (note: NoteItem) => {
    if (!confirm(`'${note.title}' 메모를 삭제할까요?`)) return;
    await api.deleteNote(note.id);
    if (selectedId === note.id) setSelectedId(null);
    await onRefresh();
  };

  return (
    <div className="h-full flex flex-col overflow-hidden bg-[var(--bg-canvas)]">
      {/* Header */}
      <div data-mac-drag="true" className="flex items-center justify-between gap-3 px-6 py-4 border-b border-[var(--border-subtle)] select-none">
        <div>
          <h1 className="text-lg font-bold tracking-tight flex items-center gap-2">
            <StickyNote className="w-5 h-5 text-[var(--accent)]" />
            개인 메모
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            직접 메모를 작성하거나 채팅에서 &quot;~ 내용을 메모에 저장해 줘&quot;라고 요청하면 자동으로 여기에 기록됩니다.
          </p>
        </div>

        <button
          type="button"
          onClick={createNew}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold hover:opacity-90 transition cursor-pointer shadow-xs whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          새 메모
        </button>
      </div>

      <div className="flex-1 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
        {/* Left List */}
        <div className="md:col-span-4 border-r border-[var(--border-subtle)] flex flex-col overflow-hidden">
          <div className="p-3 space-y-2 border-b border-[var(--border-subtle)]">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="메모 검색…"
                className="w-full bg-transparent text-xs outline-none"
              />
            </div>

            {allTags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setSelectedTag("")}
                  className={`px-2 py-0.5 rounded-full text-[11px] transition cursor-pointer ${
                    !selectedTag
                      ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                      : "bg-[var(--bg-surface)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  전체
                </button>
                {allTags.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setSelectedTag(selectedTag === t ? "" : t)}
                    className={`px-2 py-0.5 rounded-full text-[11px] transition cursor-pointer ${
                      selectedTag === t
                        ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                        : "bg-[var(--bg-surface)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                    }`}
                  >
                    #{t}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
            {filtered.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                저장된 메모가 없습니다.
              </div>
            ) : (
              filtered.map((n) => (
                <div
                  key={n.id}
                  onClick={() => setSelectedId(n.id)}
                  className={`p-3 rounded-2xl border transition cursor-pointer ${
                    activeNote?.id === n.id
                      ? "border-[var(--accent)] bg-[var(--accent-soft)]/40"
                      : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    {n.pinned && <Pin className="w-3 h-3 text-[var(--accent)] shrink-0" />}
                    <span className="text-xs font-semibold truncate flex-1">{n.title}</span>
                    <span className="text-[10.5px] text-[var(--text-muted)] shrink-0">
                      {formatShortDate(n.updated_at)}
                    </span>
                  </div>
                  <p className="text-[11.5px] text-[var(--text-muted)] line-clamp-2 mt-1">
                    {n.content || "내용 없음"}
                  </p>
                  {n.tags && n.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {n.tags.map((t) => (
                        <span
                          key={t}
                          className="px-1.5 py-0.2 rounded-full text-[10px] bg-[var(--bg-surface)] text-[var(--text-muted)]"
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right Editor */}
        <div className="md:col-span-8 flex flex-col overflow-hidden">
          {activeNote ? (
            <>
              <div className="flex items-center justify-between gap-3 px-6 py-3 border-b border-[var(--border-subtle)]">
                <input
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setDirty(true);
                  }}
                  placeholder="메모 제목"
                  className="flex-1 text-base font-bold bg-transparent outline-none"
                />
                <div className="flex items-center gap-1.5">
                  {savedNotice && (
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                      <Check className="w-3.5 h-3.5" /> 저장됨
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => togglePin(activeNote)}
                    className={`p-2 rounded-full transition cursor-pointer ${
                      activeNote.pinned
                        ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                    }`}
                    title={activeNote.pinned ? "고정 해제" : "상단 고정"}
                  >
                    <Pin className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeNote(activeNote)}
                    className="p-2 rounded-full text-[var(--text-muted)] hover:text-red-600 hover:bg-[var(--bg-hover)] transition cursor-pointer"
                    title="메모 삭제"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={saveCurrent}
                    disabled={!dirty || saving}
                    className="px-4 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] disabled:opacity-40 text-xs font-semibold transition cursor-pointer"
                  >
                    {saving ? "저장 중…" : "저장"}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2 px-6 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/40">
                <Tag className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <input
                  value={tagsText}
                  onChange={(e) => {
                    setTagsText(e.target.value);
                    setDirty(true);
                  }}
                  placeholder="태그 (쉼표로 구분, 예: 아이디어, 업무, 쇼핑)"
                  className="flex-1 bg-transparent text-xs outline-none text-[var(--text-secondary)]"
                />
              </div>

              <textarea
                value={content}
                onChange={(e) => {
                  setContent(e.target.value);
                  setDirty(true);
                }}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
                    e.preventDefault();
                    if (dirty) saveCurrent();
                  }
                }}
                placeholder="여기에 메모 내용을 자유롭게 작성하세요… (Cmd+S 저장)"
                className="flex-1 p-6 bg-transparent resize-none outline-none text-sm leading-relaxed"
              />
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center p-8 text-[var(--text-muted)]">
              <StickyNote className="w-10 h-10 opacity-30" />
              <div className="text-sm">메모를 선택하거나 새 메모를 만들어 보세요.</div>
              <button
                type="button"
                onClick={createNew}
                className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer"
              >
                첫 메모 만들기
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
