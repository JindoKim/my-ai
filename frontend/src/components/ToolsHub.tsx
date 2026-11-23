"use client";

import React, { useMemo, useState } from "react";
import { Check, Code2, Loader2, Play, RefreshCw, Sparkles, Terminal } from "lucide-react";
import type { FileAttachment, ToolSpec } from "@/lib/types";
import { api, resolveFileUrl } from "@/lib/api";
import { formatDuration } from "@/lib/utils";
import { ToolIcon } from "./ToolIcon";

interface Props {
  tools: ToolSpec[];
  onToggleTool: (name: string, enabled: boolean) => void;
  onReloadTools: () => Promise<string[]>;
  onWorkspaceChange: (target: string) => void;
  onPreviewImage: (img: FileAttachment) => void;
}

export function ToolsHub({
  tools,
  onToggleTool,
  onReloadTools,
  onWorkspaceChange,
  onPreviewImage,
}: Props) {
  const [selectedName, setSelectedName] = useState<string>(tools[0]?.name || "");
  const [argValues, setArgValues] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [reloadMsg, setReloadMsg] = useState("");
  const [testResult, setTestResult] = useState<{
    output: string;
    duration: number;
    attachments: FileAttachment[];
  } | null>(null);

  const selected = useMemo(
    () => tools.find((t) => t.name === selectedName) || tools[0] || null,
    [tools, selectedName]
  );

  const grouped = useMemo(() => {
    const map = new Map<string, { label: string; items: ToolSpec[] }>();
    for (const t of tools) {
      const entry = map.get(t.category) || { label: t.category_label, items: [] };
      entry.items.push(t);
      map.set(t.category, entry);
    }
    return Array.from(map.entries());
  }, [tools]);

  const selectTool = (t: ToolSpec) => {
    setSelectedName(t.name);
    setTestResult(null);
    const defaults: Record<string, string> = {};
    const props = t.parameters?.properties || {};
    for (const [k, meta] of Object.entries(props)) {
      defaults[k] = meta.default !== undefined ? String(meta.default) : "";
    }
    setArgValues(defaults);
  };

  const runTest = async () => {
    if (!selected) return;
    setRunning(true);
    setTestResult(null);
    try {
      const props = selected.parameters?.properties || {};
      const parsed: Record<string, unknown> = {};
      for (const [k, meta] of Object.entries(props)) {
        const raw = argValues[k] ?? "";
        if (!raw.trim() && !(selected.parameters?.required || []).includes(k)) continue;
        if (meta.type === "integer") parsed[k] = parseInt(raw, 10);
        else if (meta.type === "number") parsed[k] = parseFloat(raw);
        else if (meta.type === "boolean") parsed[k] = raw.toLowerCase() === "true";
        else parsed[k] = raw;
      }
      const res = await api.testTool(selected.name, parsed);
      setTestResult({
        output: res.output,
        duration: res.duration,
        attachments: res.attachments || [],
      });
      for (const target of res.workspace_updates || []) {
        onWorkspaceChange(target);
      }
    } catch (e) {
      setTestResult({
        output: `실행 오류: ${e instanceof Error ? e.message : String(e)}`,
        duration: 0,
        attachments: [],
      });
    } finally {
      setRunning(false);
    }
  };

  const handleReload = async () => {
    setReloading(true);
    setReloadMsg("");
    try {
      const errors = await onReloadTools();
      setReloadMsg(
        errors.length > 0 ? `로드 경고: ${errors.join(", ")}` : "커스텀 툴을 다시 불러왔습니다."
      );
    } finally {
      setReloading(false);
      setTimeout(() => setReloadMsg(""), 4000);
    }
  };

  return (
    <div className="h-full flex flex-col overflow-hidden bg-[var(--bg-canvas)]">
      {/* Header */}
      <div data-mac-drag="true" className="flex items-center justify-between gap-3 px-6 py-4 border-b border-[var(--border-subtle)] select-none">
        <div>
          <h1 className="text-lg font-bold tracking-tight flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[var(--accent)]" />
            나만의 툴 허브
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            AI가 사용하는 도구를 켜고 끄거나 LLM 없이 바로 테스트할 수 있습니다.{" "}
            <code className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[11px]">
              backend/app/tools/custom/
            </code>
            에 .py 파일을 넣으면 자동 등록됩니다.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {reloadMsg && <span className="text-xs text-[var(--accent)]">{reloadMsg}</span>}
          <button
            type="button"
            onClick={handleReload}
            disabled={reloading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${reloading ? "animate-spin" : ""}`} />
            커스텀 툴 다시 불러오기
          </button>
        </div>
      </div>

      {/* Main Split */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* Tool List */}
        <div className="lg:col-span-5 border-r border-[var(--border-subtle)] overflow-y-auto p-4 space-y-4">
          {grouped.map(([cat, group]) => (
            <div key={cat} className="space-y-1.5">
              <div className="px-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                {group.label} ({group.items.length})
              </div>
              <div className="space-y-1">
                {group.items.map((t) => {
                  const active = selected?.name === t.name;
                  return (
                    <div
                      key={t.name}
                      onClick={() => selectTool(t)}
                      className={`flex items-center gap-3 p-2.5 rounded-2xl border transition cursor-pointer ${
                        active
                          ? "border-[var(--accent)] bg-[var(--accent-soft)]/45"
                          : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)]"
                      }`}
                    >
                      <div className="w-8 h-8 rounded-xl bg-[var(--bg-surface)] text-[var(--accent)] flex items-center justify-center shrink-0">
                        <ToolIcon name={t.icon} className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold truncate">{t.label}</span>
                          {t.is_custom && (
                            <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-[var(--accent-soft)] text-[var(--accent)] font-medium">
                              커스텀
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-[var(--text-muted)] truncate">{t.name}</div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={t.enabled}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleTool(t.name, !t.enabled);
                        }}
                        className={`relative w-9 h-5 rounded-full transition shrink-0 cursor-pointer ${
                          t.enabled ? "bg-[var(--accent)]" : "bg-[var(--border-strong)]/60"
                        }`}
                      >
                        <span
                          className={`block w-4 h-4 rounded-full bg-white shadow transition-transform ${
                            t.enabled ? "translate-x-4.5" : "translate-x-0.5"
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Selected Tool Details & Direct Test Runner */}
        <div className="lg:col-span-7 overflow-y-auto p-6 space-y-5">
          {selected ? (
            <>
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
                    <ToolIcon name={selected.icon} className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold">{selected.label}</h2>
                    <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] font-mono">
                      <span>{selected.name}</span>
                      <span>·</span>
                      <span>{selected.source_file}</span>
                    </div>
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium whitespace-nowrap shrink-0 ${
                    selected.enabled
                      ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                      : "bg-[var(--bg-surface)] text-[var(--text-muted)]"
                  }`}
                >
                  {selected.enabled ? <Check className="w-3.5 h-3.5" /> : null}
                  {selected.enabled ? "활성화됨" : "비활성"}
                </span>
              </div>

              <p className="text-sm text-[var(--text-secondary)] leading-relaxed bg-[var(--bg-surface)] rounded-2xl p-3.5 border border-[var(--border-subtle)]">
                {selected.description}
              </p>

              {/* Direct Test Sandbox */}
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                    <Terminal className="w-4 h-4 text-[var(--accent)]" />
                    직접 테스트 실행
                  </div>
                  <button
                    type="button"
                    disabled={running}
                    onClick={runTest}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
                  >
                    {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                    {running ? "실행 중…" : "테스트 실행"}
                  </button>
                </div>

                {Object.entries(selected.parameters?.properties || {}).length === 0 ? (
                  <div className="text-xs text-[var(--text-muted)]">입력 파라미터가 없는 도구입니다.</div>
                ) : (
                  <div className="space-y-3">
                    {Object.entries(selected.parameters?.properties || {}).map(([pname, meta]) => {
                      const req = (selected.parameters?.required || []).includes(pname);
                      return (
                        <div key={pname} className="space-y-1">
                          <label className="flex items-center gap-1.5 text-xs font-medium">
                            <span className="font-mono">{pname}</span>
                            <span className="text-[10.5px] text-[var(--text-muted)]">({meta.type || "string"})</span>
                            {req && <span className="text-red-500">*</span>}
                          </label>
                          {meta.description && (
                            <div className="text-[11px] text-[var(--text-muted)]">{meta.description}</div>
                          )}
                          <input
                            value={argValues[pname] ?? ""}
                            onChange={(e) => setArgValues((prev) => ({ ...prev, [pname]: e.target.value }))}
                            placeholder={meta.default !== undefined ? `기본값: ${String(meta.default)}` : `${pname} 입력…`}
                            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs outline-none focus:border-[var(--accent)] transition"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}

                {testResult && (
                  <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                      <span className="font-semibold text-[var(--text-primary)]">실행 결과</span>
                      <span className="tabular-nums">{formatDuration(testResult.duration)}</span>
                    </div>
                    <pre className="p-3 rounded-xl bg-[var(--bg-surface)] text-xs font-mono whitespace-pre-wrap break-words max-h-72 overflow-y-auto">
                      {testResult.output}
                    </pre>
                    {testResult.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {testResult.attachments.map((att) =>
                          att.kind === "image" ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              key={att.id}
                              src={resolveFileUrl(att.url)}
                              alt={att.filename}
                              onClick={() => onPreviewImage(att)}
                              className="max-h-56 rounded-xl border border-[var(--border-subtle)] cursor-zoom-in"
                            />
                          ) : (
                            <a
                              key={att.id}
                              href={resolveFileUrl(att.url, true)}
                              download={att.filename}
                              className="px-3 py-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-medium"
                            >
                              다운로드: {att.filename}
                            </a>
                          )
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Schema preview */}
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/50 p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-muted)] mb-2">
                  <Code2 className="w-3.5 h-3.5" />
                  Ollama 전달 JSON 스키마
                </div>
                <pre className="text-[11px] font-mono overflow-x-auto text-[var(--text-secondary)]">
                  {JSON.stringify(selected.parameters, null, 2)}
                </pre>
              </div>
            </>
          ) : (
            <div className="text-sm text-[var(--text-muted)]">왼쪽에서 도구를 선택하세요.</div>
          )}
        </div>
      </div>
    </div>
  );
}
