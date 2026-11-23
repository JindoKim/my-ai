import type {
  AppSettings,
  CalendarEvent,
  ChatDetail,
  ChatSummary,
  FileAttachment,
  HealthInfo,
  MemoryItem,
  NoteItem,
  OllamaModel,
  ToolSpec,
} from "./types";

/**
 * Direct FastAPI base URL for zero-buffering SSE streaming & fast downloads.
 * Falls back cleanly to matching hostname on port 8000 in browser.
 */
export function getApiBase(): string {
  if (process.env.NEXT_PUBLIC_API_BASE) {
    return process.env.NEXT_PUBLIC_API_BASE.replace(/\/$/, "");
  }
  if (typeof window !== "undefined") {
    return `${window.location.protocol}//${window.location.hostname}:8000`;
  }
  return "http://127.0.0.1:8000";
}

export function resolveFileUrl(url: string, download = false): string {
  const base = getApiBase();
  const full = url.startsWith("http") ? url : `${base}${url}`;
  if (!download) return full;
  return full.includes("?") ? `${full}&download=1` : `${full}?download=1`;
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${getApiBase()}${path}`, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const data = await res.json();
      if (data?.detail) msg = String(data.detail);
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  // Health & Models
  health: () => req<HealthInfo>("/api/health"),
  listModels: () =>
    req<{ models: OllamaModel[]; default_model: string; error?: string }>("/api/models"),

  // Chats
  listChats: (q = "") =>
    req<{ chats: ChatSummary[] }>(`/api/chats${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  createChat: (title = "새 대화", model?: string) =>
    req<{ chat: ChatSummary }>("/api/chats", {
      method: "POST",
      body: JSON.stringify({ title, model }),
    }),
  getChat: (chatId: string) => req<{ chat: ChatDetail }>(`/api/chats/${chatId}`),
  updateChat: (
    chatId: string,
    patch: { title?: string; model?: string; pinned?: boolean; enabled_tools?: string[] | null }
  ) =>
    req<{ chat: ChatSummary }>(`/api/chats/${chatId}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteChat: (chatId: string) =>
    req<{ deleted: boolean }>(`/api/chats/${chatId}`, { method: "DELETE" }),
  deleteMessage: (chatId: string, messageId: string) =>
    req<{ deleted: boolean }>(`/api/chats/${chatId}/messages/${messageId}`, { method: "DELETE" }),
  cancelStream: (chatId: string) =>
    req<{ cancelled: boolean }>(`/api/chats/${chatId}/cancel`, { method: "POST" }),
  compactChat: (chatId: string) =>
    req<{ compacted: boolean; reason?: string; summarized_count?: number; summary?: string }>(
      `/api/chats/${chatId}/compact`,
      { method: "POST" }
    ),
  exportChatUrl: (chatId: string) => `${getApiBase()}/api/chats/${chatId}/export`,

  // Files
  uploadFile: async (file: File, chatId?: string): Promise<FileAttachment> => {
    const fd = new FormData();
    fd.append("file", file);
    const qs = chatId ? `?chat_id=${encodeURIComponent(chatId)}` : "";
    const res = await req<{ file: FileAttachment }>(`/api/files/upload${qs}`, {
      method: "POST",
      body: fd,
    });
    return res.file;
  },

  // Tools
  listTools: () => req<{ tools: ToolSpec[] }>("/api/tools"),
  toggleTool: (name: string, enabled: boolean) =>
    req<{ name: string; enabled: boolean }>(`/api/tools/${encodeURIComponent(name)}/toggle`, {
      method: "POST",
      body: JSON.stringify({ enabled }),
    }),
  testTool: (name: string, args: Record<string, unknown>) =>
    req<{
      name: string;
      duration: number;
      output: string;
      attachments: FileAttachment[];
      workspace_updates: string[];
    }>(`/api/tools/${encodeURIComponent(name)}/test`, {
      method: "POST",
      body: JSON.stringify({ arguments: args }),
    }),
  reloadTools: () => req<{ tools: ToolSpec[]; errors: string[] }>("/api/tools/reload", { method: "POST" }),

  // Settings
  getSettings: () => req<{ settings: AppSettings }>("/api/settings"),
  updateSettings: (patch: Partial<AppSettings>) =>
    req<{ settings: AppSettings }>("/api/settings", {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  // Memories
  listMemories: (q = "") =>
    req<{ memories: MemoryItem[] }>(`/api/memories${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  createMemory: (content: string, category = "general") =>
    req<{ memory: MemoryItem }>("/api/memories", {
      method: "POST",
      body: JSON.stringify({ content, category }),
    }),
  deleteMemory: (id: string) =>
    req<{ deleted: boolean }>(`/api/memories/${id}`, { method: "DELETE" }),

  // Notes
  listNotes: (q = "", tag = "") => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (tag) p.set("tag", tag);
    const qs = p.toString();
    return req<{ notes: NoteItem[] }>(`/api/notes${qs ? `?${qs}` : ""}`);
  },
  createNote: (body: { title: string; content: string; tags?: string[]; pinned?: boolean }) =>
    req<{ note: NoteItem }>("/api/notes", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateNote: (
    id: string,
    patch: { title?: string; content?: string; tags?: string[]; pinned?: boolean }
  ) =>
    req<{ note: NoteItem }>(`/api/notes/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteNote: (id: string) => req<{ deleted: boolean }>(`/api/notes/${id}`, { method: "DELETE" }),

  // Calendar & Todos
  listCalendar: (params?: { start_date?: string; end_date?: string; include_completed?: boolean; category?: string }) => {
    const p = new URLSearchParams();
    if (params?.start_date) p.set("start_date", params.start_date);
    if (params?.end_date) p.set("end_date", params.end_date);
    if (params?.include_completed !== undefined)
      p.set("include_completed", String(params.include_completed));
    if (params?.category) p.set("category", params.category);
    const qs = p.toString();
    return req<{ events: CalendarEvent[] }>(`/api/calendar${qs ? `?${qs}` : ""}`);
  },
  createCalendarEvent: (body: Partial<CalendarEvent> & { title: string }) =>
    req<{ event: CalendarEvent }>("/api/calendar", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateCalendarEvent: (id: string, patch: Partial<CalendarEvent>) =>
    req<{ event: CalendarEvent }>(`/api/calendar/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteCalendarEvent: (id: string) =>
    req<{ deleted: boolean }>(`/api/calendar/${id}`, { method: "DELETE" }),
};

export interface StreamHandlers {
  onStart?: (data: {
    chat_id: string;
    user_message?: unknown;
    assistant_message_id: string;
    model: string;
    think: boolean;
  }) => void;
  onStatus?: (data: { phase: string }) => void;
  onThinking?: (delta: string) => void;
  onToken?: (delta: string) => void;
  onToolStart?: (data: Record<string, unknown>) => void;
  onToolProgress?: (data: { id: string; description: string; progress?: number | null }) => void;
  onToolResult?: (data: Record<string, unknown>) => void;
  onAttachment?: (att: FileAttachment) => void;
  onUsage?: (usage: Record<string, unknown>) => void;
  onTitle?: (data: { chat_id: string; title: string }) => void;
  onWorkspaceUpdated?: (target: string) => void;
  onCompacted?: (data: Record<string, unknown>) => void;
  onError?: (message: string) => void;
  onDone?: (data: Record<string, unknown>) => void;
}

export async function streamChatMessage(
  chatId: string,
  body: {
    content?: string;
    model?: string;
    think?: boolean;
    use_tools?: boolean;
    enabled_tools?: string[] | null;
    file_ids?: string[];
    regenerate_from_message_id?: string;
    edit_message_id?: string;
  },
  handlers: StreamHandlers,
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch(`${getApiBase()}/api/chats/${chatId}/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok || !res.body) {
    throw new Error(`스트리밍 연결 실패 (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  const dispatch = (eventName: string, rawData: string) => {
    let data: Record<string, unknown> = {};
    try {
      data = JSON.parse(rawData);
    } catch {
      return;
    }
    switch (eventName) {
      case "start":
        handlers.onStart?.(data as Parameters<NonNullable<StreamHandlers["onStart"]>>[0]);
        break;
      case "status":
        handlers.onStatus?.(data as { phase: string });
        break;
      case "thinking":
        handlers.onThinking?.(String(data.delta || ""));
        break;
      case "token":
        handlers.onToken?.(String(data.delta || ""));
        break;
      case "tool_start":
        handlers.onToolStart?.(data);
        break;
      case "tool_progress":
        handlers.onToolProgress?.(data as { id: string; description: string; progress?: number | null });
        break;
      case "tool_result":
        handlers.onToolResult?.(data);
        break;
      case "attachment":
        handlers.onAttachment?.(data as unknown as FileAttachment);
        break;
      case "usage":
        handlers.onUsage?.(data);
        break;
      case "title":
        handlers.onTitle?.(data as { chat_id: string; title: string });
        break;
      case "workspace_updated":
        handlers.onWorkspaceUpdated?.(String(data.target || ""));
        break;
      case "compacted":
        handlers.onCompacted?.(data);
        break;
      case "error":
        handlers.onError?.(String(data.message || "알 수 없는 오류"));
        break;
      case "done":
        handlers.onDone?.(data);
        break;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIdx: number;
    while ((sepIdx = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, sepIdx);
      buffer = buffer.slice(sepIdx + 2);
      if (!frame.trim()) continue;

      let eventName = "message";
      const dataLines: string[] = [];
      for (const line of frame.split("\n")) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      if (dataLines.length) {
        dispatch(eventName, dataLines.join("\n"));
      }
    }
  }
}
