"use client";

import React, { useEffect, useState } from "react";
import { Check, Settings, X } from "lucide-react";
import type { AppSettings, OllamaModel } from "@/lib/types";

interface Props {
  open: boolean;
  onClose: () => void;
  settings: AppSettings | null;
  models: OllamaModel[];
  onSave: (patch: Partial<AppSettings>) => Promise<void>;
}

export function SettingsModal({ open, onClose, settings, models, onSave }: Props) {
  const [form, setForm] = useState<AppSettings | null>(settings);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && settings) setForm(settings);
  }, [open, settings]);

  if (!open || !form) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(form);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <form
        onSubmit={submit}
        className="w-full max-w-xl rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-2xl overflow-hidden flex flex-col max-h-[86vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Settings className="w-4.5 h-4.5 text-[var(--accent)]" />
            모델 및 어시스턴트 설정
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          <div className="space-y-1.5">
            <label className="font-semibold">기본 로컬 모델</label>
            <select
              value={form.default_model}
              onChange={(e) => setForm({ ...form, default_model: e.target.value })}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 outline-none font-mono"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id}
                </option>
              ))}
              {!models.some((m) => m.id === form.default_model) && (
                <option value={form.default_model}>{form.default_model}</option>
              )}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="font-semibold">기본 시스템 프롬프트</label>
            <textarea
              rows={3}
              value={form.system_prompt}
              onChange={(e) => setForm({ ...form, system_prompt: e.target.value })}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 outline-none leading-relaxed"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-semibold">Temperature ({form.temperature})</label>
              <input
                type="range"
                min="0"
                max="1.5"
                step="0.05"
                value={form.temperature}
                onChange={(e) => setForm({ ...form, temperature: parseFloat(e.target.value) })}
                className="w-full accent-[var(--accent)]"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold">Top P ({form.top_p})</label>
              <input
                type="range"
                min="0.1"
                max="1"
                step="0.05"
                value={form.top_p}
                onChange={(e) => setForm({ ...form, top_p: parseFloat(e.target.value) })}
                className="w-full accent-[var(--accent)]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-semibold">컨텍스트 길이 (num_ctx)</label>
              <input
                type="number"
                value={form.num_ctx}
                onChange={(e) => setForm({ ...form, num_ctx: parseInt(e.target.value || "16384", 10) })}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 outline-none tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold">최대 생성 토큰 (num_predict)</label>
              <input
                type="number"
                value={form.num_predict}
                onChange={(e) => setForm({ ...form, num_predict: parseInt(e.target.value || "8192", 10) })}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 outline-none tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="font-semibold">자동 압축 기준 (토큰)</label>
              <input
                type="number"
                value={form.compact_at}
                onChange={(e) => setForm({ ...form, compact_at: parseInt(e.target.value || "12000", 10) })}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 outline-none tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold">웹 읽기 상한 (글자)</label>
              <input
                type="number"
                value={form.web_fetch_max_chars}
                onChange={(e) => setForm({ ...form, web_fetch_max_chars: parseInt(e.target.value || "5000", 10) })}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 outline-none tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold">모델 유지 (keep_alive)</label>
              <input
                value={form.keep_alive}
                onChange={(e) => setForm({ ...form, keep_alive: e.target.value })}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 outline-none"
              />
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
            {[
              {
                key: "think_default" as const,
                title: "추론(Thinking) 모드 기본 켜기",
                desc: "Gemma 4의 단계별 생각 과정을 기본 활성화합니다.",
              },
              {
                key: "auto_compact" as const,
                title: "자동 컨텍스트 압축",
                desc: "기준 토큰 수를 넘으면 오래된 대화를 자동 요약합니다.",
              },
              {
                key: "memory_enabled" as const,
                title: "장기 메모리 자동 반영",
                desc: "저장된 사용자 메모리를 모든 대화의 시스템 프롬프트에 반영합니다.",
              },
              {
                key: "unload_llm_before_image" as const,
                title: "이미지 생성 전 LLM 메모리 해제 (16GB Mac 권장)",
                desc: "FLUX.2 Klein 4B 실행 전 Ollama 모델을 잠시 언로드해 메모리 스왑을 방지합니다.",
              },
            ].map((opt) => (
              <label
                key={opt.key}
                className="flex items-center justify-between gap-3 p-2.5 rounded-2xl bg-[var(--bg-surface)]/70 cursor-pointer"
              >
                <div>
                  <div className="font-semibold">{opt.title}</div>
                  <div className="text-[11px] text-[var(--text-muted)]">{opt.desc}</div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(form[opt.key])}
                  onChange={(e) => setForm({ ...form, [opt.key]: e.target.checked })}
                  className="w-4 h-4 accent-[var(--accent)] cursor-pointer shrink-0"
                />
              </label>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full text-xs text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            취소
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold hover:opacity-90 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            {saving ? "저장 중…" : "설정 저장"}
          </button>
        </div>
      </form>
    </div>
  );
}
