"use client";

import { useEffect, useMemo } from "react";
import SafeImage from "@/components/shared/SafeImage";
import MaterialIcon from "@/components/shared/MaterialIcon";
import type { CitationPreviewPayload } from "@/types/citation-preview";

interface CitationPreviewPanelProps {
  payload: CitationPreviewPayload | null;
  onClose: () => void;
}

function getFavicon(url: string): string {
  try {
    const domain = new URL(url).hostname;
    return `https://www.google.com/s2/favicons?domain=${domain}&sz=64`;
  } catch {
    return "";
  }
}

export default function CitationPreviewPanel({
  payload,
  onClose,
}: CitationPreviewPanelProps) {
  const isOpen = Boolean(payload);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  const sources = useMemo(() => payload?.sources || [], [payload]);

  if (!isOpen || !payload) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/35 backdrop-blur-[1px]"
      onClick={onClose}
      data-testid="citation-preview-overlay"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Citation Preview"
        className="absolute bottom-4 right-4 left-4 md:left-auto md:w-[420px] max-h-[80vh] overflow-hidden rounded-lg border border-gray-200 bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-start justify-between border-b border-gray-100 px-4 py-3">
          <div>
            <p className="text-[10px] uppercase tracking-widest text-gray-400 font-bold">
              Citations
            </p>
            <h3 className="text-sm font-semibold text-gray-900 mt-1">
              {payload.title}
            </h3>
            {payload.subtitle ? (
              <p className="text-xs text-gray-500 mt-1">{payload.subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-500 hover:text-primary transition-colors"
            aria-label="Close citation preview"
            autoFocus
          >
            <MaterialIcon name="close" className="text-lg" />
          </button>
        </header>

        <div className="max-h-[60vh] overflow-y-auto p-4 space-y-3">
          {sources.length > 0 ? (
            sources.map((source) => (
              <a
                key={source.url}
                href={source.url}
                target="_blank"
                rel="noreferrer"
                className="group flex gap-3 rounded-md border border-gray-100 p-2 hover:border-primary/40 hover:bg-primary/5 transition-colors"
              >
                <div className="h-14 w-14 shrink-0 overflow-hidden rounded bg-gray-100">
                  {source.thumbnailUrl ? (
                    <SafeImage
                      src={source.thumbnailUrl}
                      alt={source.domain}
                      width={56}
                      height={56}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <SafeImage
                      src={getFavicon(source.url)}
                      alt={source.domain}
                      width={56}
                      height={56}
                      className="h-full w-full object-contain p-2"
                    />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-gray-900 truncate">
                    {source.title}
                  </p>
                  <p className="text-[11px] text-gray-500 truncate mt-0.5">
                    {source.domain}
                  </p>
                  {source.dateLabel ? (
                    <p className="text-[10px] uppercase tracking-[0.14em] text-primary/55 mt-1">
                      {source.dateLabel}
                    </p>
                  ) : null}
                  <p className="text-[11px] text-primary/80 truncate mt-1">
                    {source.url}
                  </p>
                </div>
                <MaterialIcon
                  name="open_in_new"
                  className="text-sm text-gray-400 group-hover:text-primary mt-0.5"
                />
              </a>
            ))
          ) : (
            <div className="rounded-md border border-dashed border-gray-200 p-4 text-xs text-gray-500">
              No citation links are available for this item yet.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
