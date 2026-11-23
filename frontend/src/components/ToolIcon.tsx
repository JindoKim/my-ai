"use client";

import {
  BookOpen,
  Brain,
  Calculator,
  CalendarCheck,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  Clock,
  CloudSun,
  Coins,
  FileSearch,
  FileText,
  Globe,
  Image as ImageIcon,
  Presentation,
  Search,
  Sparkles,
  StickyNote,
  Table,
  Wrench,
} from "lucide-react";

const MAP = {
  search: Search,
  globe: Globe,
  clock: Clock,
  calculator: Calculator,
  "calendar-days": CalendarDays,
  "cloud-sun": CloudSun,
  "book-open": BookOpen,
  coins: Coins,
  presentation: Presentation,
  "file-text": FileText,
  "file-pdf": FileText,
  table: Table,
  image: ImageIcon,
  brain: Brain,
  "sticky-note": StickyNote,
  "file-search": FileSearch,
  "calendar-plus": CalendarPlus,
  "calendar-check": CalendarCheck,
  "check-circle": CheckCircle2,
  sparkles: Sparkles,
  wrench: Wrench,
} as const;

export function ToolIcon({ name, className = "w-4 h-4" }: { name?: string; className?: string }) {
  const Icon = (name && MAP[name as keyof typeof MAP]) || Wrench;
  return <Icon className={className} />;
}
