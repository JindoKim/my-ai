"use client";

import React, { useMemo, useState } from "react";
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  Plus,
  Trash2,
} from "lucide-react";
import type { CalendarEvent } from "@/lib/types";
import { api } from "@/lib/api";
import { CALENDAR_CATEGORIES, getMonthGrid, todayIso } from "@/lib/utils";

interface Props {
  events: CalendarEvent[];
  onRefresh: () => Promise<void>;
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

export function CalendarTodoView({ events, onRefresh }: Props) {
  const today = todayIso();
  const [todayY, todayM] = today.split("-").map(Number);

  const [viewYear, setViewYear] = useState(todayY);
  const [viewMonth0, setViewMonth0] = useState(todayM - 1);
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [categoryFilter, setCategoryFilter] = useState<string>("");

  // Quick-add form
  const [title, setTitle] = useState("");
  const [eventDate, setEventDate] = useState(today);
  const [eventTime, setEventTime] = useState("");
  const [category, setCategory] = useState<"todo" | "schedule" | "deal" | "reminder">("todo");
  const [priority, setPriority] = useState<"low" | "normal" | "high">("normal");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const cells = useMemo(() => getMonthGrid(viewYear, viewMonth0), [viewYear, viewMonth0]);

  const filteredEvents = useMemo(
    () => (categoryFilter ? events.filter((e) => e.category === categoryFilter) : events),
    [events, categoryFilter]
  );

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const e of filteredEvents) {
      const key = e.event_date || "__undated__";
      const list = map.get(key) || [];
      list.push(e);
      map.set(key, list);
    }
    return map;
  }, [filteredEvents]);

  const selectedDayEvents = eventsByDate.get(selectedDate) || [];
  const undatedEvents = eventsByDate.get("__undated__") || [];

  const moveMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth0 + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth0(d.getMonth());
  };

  const handleSelectDay = (iso: string) => {
    setSelectedDate(iso);
    setEventDate(iso);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    try {
      await api.createCalendarEvent({
        title: title.trim(),
        event_date: eventDate,
        event_time: eventTime,
        category,
        priority,
        description: description.trim(),
      });
      setTitle("");
      setEventTime("");
      setDescription("");
      await onRefresh();
    } finally {
      setSubmitting(false);
    }
  };

  const toggleDone = async (ev: CalendarEvent) => {
    await api.updateCalendarEvent(ev.id, { completed: !ev.completed });
    await onRefresh();
  };

  const removeEvent = async (ev: CalendarEvent) => {
    await api.deleteCalendarEvent(ev.id);
    await onRefresh();
  };

  const renderEventRow = (ev: CalendarEvent) => {
    const cat = CALENDAR_CATEGORIES[ev.category] || CALENDAR_CATEGORIES.todo;
    return (
      <div
        key={ev.id}
        className={`group flex items-start gap-2.5 p-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] transition ${
          ev.completed ? "opacity-60" : ""
        }`}
      >
        <button
          type="button"
          onClick={() => toggleDone(ev)}
          className="mt-0.5 text-[var(--accent)] hover:scale-110 transition cursor-pointer shrink-0"
          title={ev.completed ? "미완료로 변경" : "완료 처리"}
        >
          {ev.completed ? <CheckCircle2 className="w-4.5 h-4.5" /> : <Circle className="w-4.5 h-4.5 opacity-60" />}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className={`text-xs font-semibold ${ev.completed ? "line-through text-[var(--text-muted)]" : ""}`}>
              {ev.title}
            </span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-medium ${cat.colorClass}`}>
              {cat.label}
            </span>
            {ev.priority === "high" && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-semibold bg-red-500/12 text-red-600 dark:text-red-400">
                중요
              </span>
            )}
          </div>
          {ev.event_time && (
            <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)] mt-0.5">
              <Clock className="w-3 h-3" />
              <span>{ev.event_time}</span>
            </div>
          )}
          {ev.description && (
            <p className="text-[11.5px] text-[var(--text-secondary)] mt-1 whitespace-pre-wrap">{ev.description}</p>
          )}
        </div>

        <button
          type="button"
          onClick={() => removeEvent(ev)}
          className="p-1 rounded-full opacity-0 group-hover:opacity-100 text-[var(--text-muted)] hover:text-red-600 hover:bg-[var(--bg-hover)] transition cursor-pointer"
          title="삭제"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  };

  return (
    <div className="h-full flex flex-col overflow-hidden bg-[var(--bg-canvas)]">
      {/* Header */}
      <div data-mac-drag="true" className="flex items-center justify-between gap-3 px-6 py-4 border-b border-[var(--border-subtle)] flex-wrap select-none">
        <div>
          <h1 className="text-lg font-bold tracking-tight flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-[var(--accent)]" />
            캘린더 · 할 일 &amp; 할인·행사 관리
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            채팅에서 &quot;내일 오후 2시 회의 캘린더에 등록해 줘&quot; 또는 &quot;이번 주 할인 행사 일정 저장해 줘&quot;라고 말하면 자동 연동됩니다.
          </p>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {[
            { id: "", label: "전체" },
            { id: "todo", label: "할 일" },
            { id: "schedule", label: "일정" },
            { id: "deal", label: "할인·행사" },
            { id: "reminder", label: "알림" },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setCategoryFilter(f.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition cursor-pointer ${
                categoryFilter === f.id
                  ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                  : "bg-[var(--bg-surface)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Split */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* Left: Monthly Calendar */}
        <div className="lg:col-span-7 border-r border-[var(--border-subtle)] p-5 flex flex-col overflow-y-auto">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold tabular-nums">
                {viewYear}년 {viewMonth0 + 1}월
              </h2>
              <button
                type="button"
                onClick={() => {
                  setViewYear(todayY);
                  setViewMonth0(todayM - 1);
                  handleSelectDay(today);
                }}
                className="px-2.5 py-1 rounded-full text-[11px] font-medium border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                오늘
              </button>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => moveMonth(-1)}
                className="p-1.5 rounded-full hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => moveMonth(1)}
                className="p-1.5 rounded-full hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 mb-1.5 text-center text-[11px] font-semibold text-[var(--text-muted)]">
            {WEEKDAYS.map((w, idx) => (
              <div key={w} className={idx === 0 ? "text-red-500" : idx === 6 ? "text-blue-500" : ""}>
                {w}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5 flex-1">
            {cells.map((cell) => {
              const dayItems = eventsByDate.get(cell.date) || [];
              const isToday = cell.date === today;
              const isSelected = cell.date === selectedDate;
              return (
                <button
                  key={cell.date}
                  type="button"
                  onClick={() => handleSelectDay(cell.date)}
                  className={`min-h-[78px] p-1.5 rounded-2xl border text-left flex flex-col gap-1 transition cursor-pointer ${
                    isSelected
                      ? "border-[var(--accent)] bg-[var(--accent-soft)]/35"
                      : "border-[var(--border-subtle)]/70 bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)]"
                  } ${!cell.inMonth ? "opacity-40" : ""}`}
                >
                  <span
                    className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-semibold tabular-nums ${
                      isToday ? "bg-[var(--accent)] text-[var(--accent-fg)]" : ""
                    }`}
                  >
                    {cell.day}
                  </span>
                  <div className="space-y-0.5 w-full overflow-hidden">
                    {dayItems.slice(0, 2).map((ev) => {
                      const cat = CALENDAR_CATEGORIES[ev.category] || CALENDAR_CATEGORIES.todo;
                      return (
                        <div
                          key={ev.id}
                          className={`truncate rounded-md px-1 py-0.2 text-[10px] font-medium ${cat.colorClass} ${
                            ev.completed ? "line-through opacity-60" : ""
                          }`}
                        >
                          {ev.title}
                        </div>
                      );
                    })}
                    {dayItems.length > 2 && (
                      <div className="text-[10px] text-[var(--text-muted)] px-1">+{dayItems.length - 2}개 더</div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Day Items + Quick Add + Undated Todos */}
        <div className="lg:col-span-5 p-5 overflow-y-auto space-y-5 bg-[var(--bg-surface)]/35">
          {/* Quick-add form */}
          <form
            onSubmit={handleAdd}
            className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-3"
          >
            <div className="text-xs font-bold flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-[var(--accent)]" />
              새 항목 추가
            </div>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="제목 (예: 장보기, 쿠팡 세일 마감, 팀 미팅)"
              required
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs outline-none focus:border-[var(--accent)]"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs outline-none"
              />
              <input
                type="time"
                value={eventTime}
                onChange={(e) => setEventTime(e.target.value)}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as typeof category)}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs outline-none"
              >
                <option value="todo">할 일</option>
                <option value="schedule">일정</option>
                <option value="deal">할인·행사</option>
                <option value="reminder">알림</option>
              </select>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as typeof priority)}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs outline-none"
              >
                <option value="normal">보통 우선순위</option>
                <option value="high">높음 (중요)</option>
                <option value="low">낮음</option>
              </select>
            </div>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="상세 메모 (선택)"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs outline-none"
            />
            <button
              type="submit"
              disabled={submitting || !title.trim()}
              className="w-full py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] disabled:opacity-45 text-xs font-semibold transition cursor-pointer"
            >
              {submitting ? "저장 중…" : "캘린더에 저장"}
            </button>
          </form>

          {/* Selected Date List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-[var(--text-primary)]">{selectedDate} 일정 · 할 일</h3>
              <span className="text-[11px] text-[var(--text-muted)]">{selectedDayEvents.length}건</span>
            </div>
            {selectedDayEvents.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-4 text-center text-xs text-[var(--text-muted)]">
                이 날짜에 등록된 항목이 없습니다.
              </div>
            ) : (
              <div className="space-y-2">{selectedDayEvents.map(renderEventRow)}</div>
            )}
          </div>

          {/* Undated To-dos */}
          {undatedEvents.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-[var(--text-primary)]">날짜 미지정 할 일</h3>
                <span className="text-[11px] text-[var(--text-muted)]">{undatedEvents.length}건</span>
              </div>
              <div className="space-y-2">{undatedEvents.map(renderEventRow)}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
