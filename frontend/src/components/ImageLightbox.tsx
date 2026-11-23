"use client";

import { useEffect } from "react";
import { Download, X } from "lucide-react";
import type { FileAttachment } from "@/lib/types";
import { resolveFileUrl } from "@/lib/api";

interface Props {
  image: FileAttachment | null;
  onClose: () => void;
}

export function ImageLightbox({ image, onClose }: Props) {
  useEffect(() => {
    if (!image) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [image, onClose]);

  if (!image) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="relative max-w-5xl max-h-[90vh] flex flex-col items-center gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="absolute -top-11 right-0 flex items-center gap-2">
          <a
            href={resolveFileUrl(image.url, true)}
            download={image.filename}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white px-3.5 py-1.5 text-xs font-medium transition"
          >
            <Download className="w-3.5 h-3.5" />
            다운로드
          </a>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-white/15 hover:bg-white/25 text-white p-1.5 transition cursor-pointer"
            aria-label="닫기"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={resolveFileUrl(image.url)}
          alt={image.filename}
          className="max-w-full max-h-[82vh] rounded-2xl object-contain shadow-2xl"
        />
        {(image.prompt || image.filename) && (
          <div className="max-w-2xl text-center text-xs text-white/80 line-clamp-2 px-3">
            {image.prompt || image.filename}
          </div>
        )}
      </div>
    </div>
  );
}
