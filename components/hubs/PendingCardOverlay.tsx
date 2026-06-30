"use client";

import { useState, type MouseEvent } from "react";

interface PendingCardOverlayProps {
  disabled?: boolean;
  onAccept: () => void;
  onHide: () => void;
  onDelete: () => void;
  onPreview?: () => void;
}

/** Prevent the underlying Link from navigating */
function stop(e: MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
}

export default function PendingCardOverlay({
  disabled = false,
  onAccept,
  onHide,
  onDelete,
  onPreview,
}: PendingCardOverlayProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (confirmDelete) {
    return (
      <div
        className="absolute inset-0 z-30 flex items-center justify-center bg-primary/60 backdrop-blur-[2px] rounded"
        onClick={stop}
      >
        <div className="text-center px-4">
          <p className="text-white text-sm font-semibold mb-4">
            Permanently delete this card?
          </p>
          <div className="flex items-center justify-center gap-3">
            <button
              disabled={disabled}
              onClick={(e) => { stop(e); if (!disabled) onDelete(); }}
              className="px-4 py-2 bg-red-500 text-white text-[10px] uppercase tracking-widest font-bold rounded hover:bg-red-600 transition-colors"
            >
              Delete
            </button>
            <button
              onClick={(e) => { stop(e); setConfirmDelete(false); }}
              className="px-4 py-2 bg-white/20 text-white text-[10px] uppercase tracking-widest font-bold rounded hover:bg-white/30 transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* NEW badge — positioned to avoid overlap with themeTag (which is top-3 left-3) */}
      <div
        className="absolute top-3 right-3 z-30 bg-amber-400 text-primary px-2.5 py-1 text-[9px] font-bold uppercase tracking-[0.15em] shadow-sm pointer-events-none"
      >
        New
      </div>

      {/* Bottom action bar — larger buttons, better contrast, click-safe */}
      <div
        className="absolute bottom-0 inset-x-0 z-30 bg-gradient-to-t from-primary/80 via-primary/50 to-transparent pt-12 pb-4 px-4"
        onClick={stop}
      >
        {onPreview && (
          <button
            disabled={disabled}
            onClick={(e) => { stop(e); if (!disabled) onPreview(); }}
            className="mx-auto mb-2 flex items-center gap-1 text-white/90 hover:text-white text-[10px] uppercase tracking-widest font-bold transition-colors disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-[13px]">visibility</span>
            Preview
          </button>
        )}
        <div className="flex items-center justify-center gap-2.5">
          <button
            disabled={disabled}
            onClick={(e) => { stop(e); if (!disabled) onAccept(); }}
            className="flex-1 py-2.5 bg-white text-primary text-[10px] uppercase tracking-widest font-bold rounded hover:bg-emerald-50 transition-colors text-center shadow-sm disabled:opacity-60 disabled:cursor-wait"
          >
            Accept
          </button>
          <button
            disabled={disabled}
            onClick={(e) => { stop(e); if (!disabled) onHide(); }}
            className="flex-1 py-2.5 bg-white/25 text-white text-[10px] uppercase tracking-widest font-bold rounded hover:bg-white/35 transition-colors text-center disabled:opacity-60 disabled:cursor-wait"
          >
            Hide
          </button>
          <button
            disabled={disabled}
            onClick={(e) => { stop(e); if (!disabled) setConfirmDelete(true); }}
            className="py-2.5 px-3.5 bg-red-500/30 text-red-100 text-[10px] uppercase tracking-widest font-bold rounded hover:bg-red-500/50 transition-colors disabled:opacity-60 disabled:cursor-wait"
          >
            Delete
          </button>
        </div>
      </div>
    </>
  );
}
