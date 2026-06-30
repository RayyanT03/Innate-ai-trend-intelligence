"use client";

import { useState } from "react";
import SafeImage from "@/components/shared/SafeImage";
import MaterialIcon from "@/components/shared/MaterialIcon";
import type { ManagedCard, CardStatus } from "@/types/home";

interface CardPoolHistoryModalProps {
  cards: ManagedCard[];
  sectionName: string;
  onAction: (
    cardId: string,
    action: "promote" | "hide" | "unhide" | "delete"
  ) => void;
  onClose: () => void;
}

const STATUS_ORDER: Record<CardStatus, number> = {
  promoted: 0,
  pending: 1,
  queued: 2,
  hidden: 3,
};

export default function CardPoolHistoryModal({
  cards,
  sectionName,
  onAction,
  onClose,
}: CardPoolHistoryModalProps) {
  const [deletingCardId, setDeletingCardId] = useState<string | null>(null);
  const [previewCard, setPreviewCard] = useState<ManagedCard | null>(null);

  const sorted = [...cards].sort((a, b) => {
    const statusDiff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (statusDiff !== 0) return statusDiff;
    return new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime();
  });

  const promoted = cards.filter((c) => c.status === "promoted").length;
  const pending = cards.filter((c) => c.status === "pending").length;
  const queued = cards.filter((c) => c.status === "queued").length;
  const hidden = cards.filter((c) => c.status === "hidden").length;

  const handleDelete = (cardId: string) => {
    onAction(cardId, "delete");
    setDeletingCardId(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-primary/40 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Modal */}
      <div className="relative w-full max-w-6xl mx-4 my-8 bg-white shadow-2xl border border-stone-200/60 rounded-xl overflow-hidden min-h-[60vh]">
        {/* Top accent */}
        <div className="h-[2px] bg-gradient-to-r from-transparent via-amber-400/50 to-transparent" />

        {/* Header */}
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-sm border-b border-stone-100 px-8 py-5 flex items-center justify-between">
          <div>
            <h3 className="font-display text-2xl text-primary">Card History</h3>
            <p className="text-[10px] uppercase tracking-[0.2em] text-gray-400 font-bold mt-0.5">
              {sectionName}
            </p>
          </div>
          <div className="flex items-center gap-5">
            {/* Counts */}
            <div className="flex items-center gap-3 text-[9px] uppercase tracking-widest font-bold">
              <span className="text-primary/70">
                {promoted} promoted
              </span>
              <span className="text-stone-300">|</span>
              <span className="text-amber-600/70">{pending} pending</span>
              <span className="text-stone-300">|</span>
              <span className="text-sky-700/70">{queued} queued</span>
              <span className="text-stone-300">|</span>
              <span className="text-gray-400">{hidden} hidden</span>
            </div>
            <button
              onClick={onClose}
              className="w-8 h-8 flex items-center justify-center text-gray-400 hover:text-primary transition-colors rounded-full hover:bg-stone-100"
            >
              <MaterialIcon name="close" className="text-xl" />
            </button>
          </div>
        </div>

        {/* Card grid */}
        <div className="px-8 py-6">
          {sorted.length === 0 ? (
            <p className="text-center text-gray-400 py-16 text-sm">
              No cards in this section yet.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {sorted.map((card) => (
                <div
                  key={card.cardId}
                  className={`relative flex gap-3 p-3 rounded-lg border transition-all ${
                    card.status === "promoted"
                      ? "border-l-[3px] border-l-primary border-stone-200/60 bg-white"
                      : card.status === "pending"
                        ? "border-l-[3px] border-l-amber-400 border-stone-200/60 bg-amber-50/30"
                        : card.status === "queued"
                          ? "border-l-[3px] border-l-sky-500 border-stone-200/60 bg-sky-50/30"
                          : "border-stone-200/40 bg-stone-50/50 opacity-50"
                  }`}
                >
                  {/* Thumbnail */}
                  <div className="w-16 h-16 shrink-0 rounded overflow-hidden bg-stone-100">
                    {card.imageUrl ? (
                      <SafeImage
                        src={card.imageUrl}
                        alt={card.imageAlt || card.title}
                        width={64}
                        height={64}
                        unoptimized={card.imageUrl.startsWith("http")}
                        className="w-full h-full object-cover"
                        fallbackText={card.title}
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-stone-300">
                        <MaterialIcon name="image" className="text-2xl" />
                      </div>
                    )}
                  </div>

                  {/* Content */}
                  <div className="flex-1 min-w-0">
                    <h4 className="text-sm font-semibold text-primary leading-tight line-clamp-1">
                      {card.title}
                    </h4>
                    <p className="text-[11px] text-gray-500 leading-relaxed mt-0.5 line-clamp-2">
                      {card.description}
                    </p>
                    <div className="flex items-center gap-2 mt-1.5">
                      {card.citationUrls && card.citationUrls.length > 0 && (
                        <span className="text-[8px] uppercase tracking-widest font-bold text-gray-400 bg-stone-100 px-1.5 py-0.5 rounded">
                          {card.citationUrls.length} sources
                        </span>
                      )}
                      <span className="text-[8px] text-gray-300">
                        {new Date(card.addedAt).toLocaleDateString("en-GB", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </span>
                    </div>
                  </div>

                  {/* Action buttons */}
                  <div className="flex flex-col gap-1 shrink-0">
                    <button
                      onClick={() => setPreviewCard(card)}
                      title="Preview"
                      className="w-6 h-6 flex items-center justify-center rounded text-gray-400 hover:text-primary hover:bg-stone-100 transition-colors"
                    >
                      <MaterialIcon name="open_in_full" className="text-sm" />
                    </button>
                    {card.status !== "promoted" && (
                      <button
                        onClick={() => onAction(card.cardId, "promote")}
                        title="Promote to visible"
                        className="w-6 h-6 flex items-center justify-center rounded text-primary/50 hover:text-primary hover:bg-stone-100 transition-colors"
                      >
                        <MaterialIcon
                          name="arrow_upward"
                          className="text-sm"
                        />
                      </button>
                    )}
                    {card.status === "hidden" && (
                      <button
                        onClick={() => onAction(card.cardId, "unhide")}
                        title="Unhide (return to rotation)"
                        className="w-6 h-6 flex items-center justify-center rounded text-sky-500/70 hover:text-sky-700 hover:bg-sky-50 transition-colors"
                      >
                        <MaterialIcon name="restore" className="text-sm" />
                      </button>
                    )}
                    {card.status !== "hidden" && (
                      <button
                        onClick={() => onAction(card.cardId, "hide")}
                        title="Hide"
                        className="w-6 h-6 flex items-center justify-center rounded text-gray-400 hover:text-gray-600 hover:bg-stone-100 transition-colors"
                      >
                        <MaterialIcon
                          name="visibility_off"
                          className="text-sm"
                        />
                      </button>
                    )}
                    <button
                      onClick={() => setDeletingCardId(card.cardId)}
                      title="Delete"
                      className="w-6 h-6 flex items-center justify-center rounded text-red-300 hover:text-red-500 hover:bg-red-50 transition-colors"
                    >
                      <MaterialIcon name="delete" className="text-sm" />
                    </button>
                  </div>

                  {/* Delete confirmation overlay */}
                  {deletingCardId === card.cardId && (
                    <div className="absolute inset-0 z-10 bg-white/95 backdrop-blur-[1px] rounded-lg flex items-center justify-center gap-3">
                      <span className="text-xs text-gray-600">
                        Delete permanently?
                      </span>
                      <button
                        onClick={() => handleDelete(card.cardId)}
                        className="px-2.5 py-1 bg-red-500 text-white text-[9px] uppercase tracking-widest font-bold rounded hover:bg-red-600 transition-colors"
                      >
                        Delete
                      </button>
                      <button
                        onClick={() => setDeletingCardId(null)}
                        className="px-2.5 py-1 bg-stone-100 text-gray-600 text-[9px] uppercase tracking-widest font-bold rounded hover:bg-stone-200 transition-colors"
                      >
                        Keep
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Read-only card preview */}
      {previewCard && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-primary/50 backdrop-blur-sm"
            onClick={() => setPreviewCard(null)}
          />
          <div className="relative w-full max-w-lg bg-white rounded-xl shadow-2xl border border-stone-200/60 overflow-hidden max-h-[85vh] flex flex-col">
            <div className="relative h-56 shrink-0 bg-stone-100">
              {previewCard.imageUrl ? (
                <SafeImage
                  src={previewCard.imageUrl}
                  alt={previewCard.imageAlt || previewCard.title}
                  width={512}
                  height={224}
                  unoptimized={previewCard.imageUrl.startsWith("http")}
                  className="w-full h-full object-cover"
                  fallbackText={previewCard.title}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-stone-300">
                  <MaterialIcon name="image" className="text-5xl" />
                </div>
              )}
              <button
                onClick={() => setPreviewCard(null)}
                className="absolute top-2 right-2 w-8 h-8 flex items-center justify-center rounded-full bg-white/90 text-gray-500 hover:text-primary transition-colors"
              >
                <MaterialIcon name="close" className="text-lg" />
              </button>
              <span className="absolute bottom-2 left-3 text-[9px] uppercase tracking-widest font-bold text-white bg-primary/70 px-2 py-1 rounded">
                {previewCard.status}
              </span>
            </div>
            <div className="p-6 overflow-y-auto">
              <h4 className="font-display text-xl text-primary leading-tight">
                {previewCard.title}
              </h4>
              {previewCard.source && (
                <p className="text-[11px] uppercase tracking-widest text-gray-400 font-bold mt-1">
                  {previewCard.source}
                </p>
              )}
              <p className="text-sm text-gray-600 leading-relaxed mt-3 whitespace-pre-line">
                {previewCard.description}
              </p>
              {previewCard.citationUrls && previewCard.citationUrls.length > 0 && (
                <div className="mt-4 border-t border-stone-100 pt-3">
                  <p className="text-[9px] uppercase tracking-widest font-bold text-gray-400 mb-2">
                    {previewCard.citationUrls.length} source
                    {previewCard.citationUrls.length > 1 ? "s" : ""}
                  </p>
                  <ul className="space-y-1">
                    {previewCard.citationUrls.map((url) => (
                      <li key={url} className="truncate">
                        <a
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] text-sky-700 hover:underline"
                        >
                          {url}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
