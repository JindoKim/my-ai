export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, i);
  return `${val >= 10 || i === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`;
}

export function formatDuration(sec?: number): string {
  if (sec == null) return "";
  if (sec < 1) return `${Math.max(10, Math.round(sec * 1000))}ms`;
  if (sec < 60) return `${sec.toFixed(1)}초`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}분 ${s}초`;
}

export function formatNumber(n?: number): string {
  return Number(n || 0).toLocaleString("ko-KR");
}

export function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function formatShortDate(iso: string): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    if (sameDay) {
      return d.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
    }
    return d.toLocaleDateString("ko-KR", { month: "short", day: "numeric" });
  } catch {
    return iso.slice(0, 10);
  }
}

export function getMonthGrid(year: number, monthIndex0: number): { date: string; day: number; inMonth: boolean }[] {
  const first = new Date(year, monthIndex0, 1);
  const startDow = first.getDay(); // 0=Sun
  const start = new Date(year, monthIndex0, 1 - startDow);
  const cells: { date: string; day: number; inMonth: boolean }[] = [];
  for (let i = 0; i < 42; i++) {
    const cur = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, "0");
    const day = String(cur.getDate()).padStart(2, "0");
    cells.push({
      date: `${y}-${m}-${day}`,
      day: cur.getDate(),
      inMonth: cur.getMonth() === monthIndex0,
    });
  }
  return cells;
}

export function summarizeToolArgs(args: Record<string, unknown> | undefined): string {
  if (!args || typeof args !== "object") return "";
  const priorityKeys = ["query", "url", "prompt", "title", "expression", "city", "event_date", "text"];
  for (const k of priorityKeys) {
    const v = args[k];
    if (typeof v === "string" && v.trim()) {
      return v.replace(/\s+/g, " ").trim().slice(0, 120);
    }
  }
  const firstStr = Object.values(args).find((v) => typeof v === "string" && v.trim());
  if (typeof firstStr === "string") return firstStr.replace(/\s+/g, " ").trim().slice(0, 120);
  const s = JSON.stringify(args);
  return s === "{}" ? "" : s.slice(0, 120);
}

export const CALENDAR_CATEGORIES: Record<string, { label: string; colorClass: string; dot: string }> = {
  todo: { label: "할 일", colorClass: "bg-blue-500/12 text-blue-600 dark:text-blue-300", dot: "#0b57d0" },
  schedule: { label: "일정", colorClass: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300", dot: "#188038" },
  deal: { label: "할인·행사", colorClass: "bg-amber-500/15 text-amber-700 dark:text-amber-300", dot: "#e37400" },
  reminder: { label: "알림", colorClass: "bg-purple-500/12 text-purple-700 dark:text-purple-300", dot: "#7c3aed" },
};
