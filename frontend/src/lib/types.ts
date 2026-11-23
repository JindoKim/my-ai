export interface OllamaModel {
  id: string;
  name: string;
  size: number;
  modified_at: string;
  parameter_size: string;
  quantization: string;
  family: string;
  capabilities: string[];
  context_length: number | null;
}

export interface FileAttachment {
  id: string;
  filename: string;
  mime_type: string;
  size: number;
  kind: "image" | "file";
  url: string;
  prompt?: string;
  width?: number;
  height?: number;
  has_text?: boolean;
  text_preview?: string;
}

export interface ToolCallRecord {
  id: string;
  name: string;
  label: string;
  icon: string;
  arguments: Record<string, unknown>;
  status: "running" | "done" | "error";
  progress_text?: string;
  progress?: number | null;
  result?: string;
  duration?: number;
}

export interface MessageUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  tokens_per_sec?: number;
  eval_duration_ms?: number;
  total_duration_ms?: number;
  wall_duration_s?: number;
  num_ctx?: number;
}

export interface ChatMessage {
  id: string;
  chat_id: string;
  role: "user" | "assistant";
  content: string;
  thinking: string;
  tool_calls: ToolCallRecord[];
  attachments: FileAttachment[];
  usage: MessageUsage;
  model: string;
  status: "streaming" | "done" | "aborted" | "error";
  created_at: string;
}

export interface ChatSummary {
  id: string;
  title: string;
  model: string;
  pinned: boolean;
  context_summary: string;
  summary_upto_msg_id: string;
  enabled_tools: string[] | null;
  created_at: string;
  updated_at: string;
}

export interface ChatDetail extends ChatSummary {
  messages: ChatMessage[];
  files: FileAttachment[];
}

export interface ToolSpec {
  name: string;
  label: string;
  description: string;
  category: string;
  category_label: string;
  icon: string;
  parameters: {
    type: string;
    properties?: Record<
      string,
      {
        type?: string;
        description?: string;
        default?: unknown;
      }
    >;
    required?: string[];
  };
  is_custom: boolean;
  source_file: string;
  enabled: boolean;
}

export interface MemoryItem {
  id: string;
  content: string;
  category: string;
  created_at: string;
  updated_at: string;
}

export interface NoteItem {
  id: string;
  title: string;
  content: string;
  tags: string[];
  pinned: boolean;
  created_at: string;
  updated_at: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  description: string;
  event_date: string; // YYYY-MM-DD or ""
  event_time: string; // HH:MM or ""
  end_time: string;
  category: "todo" | "schedule" | "deal" | "reminder" | string;
  priority: "low" | "normal" | "high" | string;
  completed: boolean;
  created_at: string;
  updated_at: string;
}

export interface AppSettings {
  default_model: string;
  system_prompt: string;
  temperature: number;
  top_p: number;
  top_k: number;
  num_ctx: number;
  num_predict: number;
  keep_alive: string;
  think_default: boolean;
  auto_compact: boolean;
  compact_at: number;
  web_fetch_max_chars: number;
  unload_llm_before_image: boolean;
  memory_enabled: boolean;
  disabled_tools: string[];
}

export interface HealthInfo {
  status: string;
  ollama: { ok: boolean; version?: string; error?: string };
  flux_ready: boolean;
}

export type WorkspaceTab = "chat" | "notes" | "calendar" | "tools";
