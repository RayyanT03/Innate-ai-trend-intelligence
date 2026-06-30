"use client";

import { useState, type ReactNode } from "react";
import CitationLinks from "@/components/shared/CitationLinks";
import type { ManagedCard } from "@/types/home";
import PendingCardOverlay from "./PendingCardOverlay";
import CardPreviewModal from "./CardPreviewModal";

interface PendingReviewCardProps {
  card: ManagedCard;
  children: ReactNode;
  showCitations?: boolean;
  resolveCitationDates?: boolean;
  disabled?: boolean;
  onAccept: () => void;
  onHide: () => void;
  onDelete: () => void;
}

export default function PendingReviewCard({
  card,
  children,
  showCitations = false,
  resolveCitationDates = false,
  disabled = false,
  onAccept,
  onHide,
  onDelete,
}: PendingReviewCardProps) {
  const [isPreviewOpen, setPreviewOpen] = useState(false);

  return (
    <div className="min-h-full" data-testid="pending-review-card">
      <div className="relative">
        <div className="pointer-events-none pb-14">{children}</div>
        <PendingCardOverlay
          disabled={disabled}
          onAccept={onAccept}
          onHide={onHide}
          onDelete={onDelete}
          onPreview={() => setPreviewOpen(true)}
        />
      </div>
      <CardPreviewModal
        card={card}
        isOpen={isPreviewOpen}
        disabled={disabled}
        resolveCitationDates={resolveCitationDates}
        onAccept={onAccept}
        onHide={onHide}
        onDelete={onDelete}
        onClose={() => setPreviewOpen(false)}
      />
      {showCitations && (
        <div className="mt-3 rounded border border-amber-200/70 bg-amber-50/45 px-3 py-2 shadow-sm">
          <CitationLinks
            sourceUrl={card.sourceUrl}
            citationUrls={card.citationUrls}
            citationMetadata={card.citationMetadata}
            verifiedAt={card.sourceVerifiedAt}
            resolveDates={resolveCitationDates}
            className="mt-0 border-amber-200/70"
          />
        </div>
      )}
    </div>
  );
}
