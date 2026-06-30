"use client";

import { useCallback, useEffect, useState } from "react";
import SafeImage from "@/components/shared/SafeImage";
import CitationLinks from "@/components/shared/CitationLinks";
import MaterialIcon from "@/components/shared/MaterialIcon";
import type { ManagedCard } from "@/types/home";

interface CardPreviewModalProps {
  card: ManagedCard;
  isOpen: boolean;
  disabled?: boolean;
  resolveCitationDates?: boolean;
  onAccept: () => void;
  onHide: () => void;
  onDelete: () => void;
  onClose: () => void;
}

/**
 * Full preview of a pending ("unpromoted") card so a reviewer can judge it
 * before accepting: large photo, title, full description, and supporting
 * citations, with Accept / Dismiss / Delete actions inside the modal.
 */
export default function CardPreviewModal({
  card,
  isOpen,
  disabled = false,
  resolveCitationDates = false,
  onAccept,
  onHide,
  onDelete,
  onClose,
}: CardPreviewModalProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Close + reset the inline delete confirm so reopening starts fresh.
  const handleClose = useCallback(() => {
    setConfirmDelete(false);
    onClose();
  }, [onClose]);

  // Escape to close
  useEffect(() => {
    if (!isOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") handleClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, handleClose]);

  // Lock background scroll while open
  useEffect(() => {
    if (!isOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const fallbackSources = (card.alternativeImages || [])
    .map((image) => image.imageUrl)
    .filter((url): url is string => Boolean(url));

  return (
    <div
      className="fixed inset-0 z-[120] flex items-stretch justify-center md:items-center"
      onClick={handleClose}
    >
      {/* Backdrop */}
      <div className="absolute inset-0 bg-primary/30 backdrop-blur-sm" />

      {/* Dialog — full-screen sheet on mobile, centered card on desktop */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={card.title}
        className="relative flex w-full flex-col overflow-hidden bg-white shadow-2xl md:mx-4 md:my-8 md:max-h-[88vh] md:max-w-2xl md:rounded-xl md:border md:border-stone-200/60"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top accent — signals pending/new */}
        <div className="h-[2px] bg-gradient-to-r from-transparent via-amber-400/50 to-transparent" />

        {/* Close button */}
        <button
          type="button"
          autoFocus
          onClick={handleClose}
          aria-label="Close preview"
          className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white/85 text-primary shadow-sm backdrop-blur-sm transition-colors hover:bg-white"
        >
          <MaterialIcon name="close" className="text-lg" />
        </button>

        {/* Hero image */}
        <div className="relative aspect-[16/9] w-full flex-shrink-0 bg-stone-100">
          <SafeImage
            src={card.imageUrl}
            alt={card.imageAlt || card.title}
            fill
            sizes="(max-width: 768px) 100vw, 42rem"
            className="object-cover"
            fallbackText={card.title}
            fallbackSources={fallbackSources}
          />
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-6 py-6 md:px-8">
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-600">
            {card.badge || "Pending Review"}
          </p>
          <h2 className="mt-2 font-display text-3xl leading-tight text-primary md:text-4xl">
            {card.title}
          </h2>
          {card.source ? (
            <p className="mt-2 text-[11px] uppercase tracking-[0.15em] text-gray-400">
              {card.source}
            </p>
          ) : null}
          <p className="mt-4 whitespace-pre-line text-base leading-relaxed text-gray-600">
            {card.description}
          </p>
          {card.quote ? (
            <blockquote className="mt-4 border-l-2 border-amber-300/70 pl-4 font-display text-lg italic leading-relaxed text-primary/80">
              {card.quote}
            </blockquote>
          ) : null}
          <CitationLinks
            sourceUrl={card.sourceUrl}
            citationUrls={card.citationUrls}
            citationMetadata={card.citationMetadata}
            verifiedAt={card.sourceVerifiedAt}
            resolveDates={resolveCitationDates}
          />
        </div>

        {/* Sticky action footer */}
        <div className="sticky bottom-0 flex items-center gap-3 border-t border-stone-200/60 bg-white px-6 py-4 md:px-8">
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              onAccept();
              handleClose();
            }}
            className="flex-1 rounded-lg bg-primary py-3 text-[11px] font-bold uppercase tracking-[0.2em] text-white transition-colors hover:bg-primary/90 disabled:cursor-wait disabled:opacity-60"
          >
            Accept Card
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              onHide();
              handleClose();
            }}
            className="rounded-lg px-5 py-3 text-[11px] font-bold uppercase tracking-[0.2em] text-gray-500 transition-colors hover:text-primary disabled:cursor-wait disabled:opacity-60"
          >
            Dismiss
          </button>
          {confirmDelete ? (
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                onDelete();
                handleClose();
              }}
              className="rounded-lg bg-red-500 px-4 py-3 text-[11px] font-bold uppercase tracking-[0.2em] text-white transition-colors hover:bg-red-600 disabled:cursor-wait disabled:opacity-60"
            >
              Confirm Delete
            </button>
          ) : (
            <button
              type="button"
              disabled={disabled}
              onClick={() => setConfirmDelete(true)}
              aria-label="Delete card"
              className="flex h-11 w-11 items-center justify-center rounded-lg text-red-500 transition-colors hover:bg-red-50 hover:text-red-600 disabled:cursor-wait disabled:opacity-60"
            >
              <MaterialIcon name="delete" className="text-lg" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
