"use client";

import { useState } from "react";
import TrendEditCard from "./TrendEditCard";
import MaterialIcon from "@/components/shared/MaterialIcon";
import {
  getCuratedFallbackImageUrl,
  type FallbackImageHub,
} from "@/lib/fallback-images";
import type { HomeTrendSection, HomeTrend } from "@/types/home";

interface EditableTrendSectionProps {
  section: HomeTrendSection;
  hub?: "home" | "beauty";
  editScope?: "main" | "personal";
  onSave: (updated: HomeTrendSection) => Promise<void>;
  onCancel: () => void;
}

const MAX_TRENDS_PER_SECTION = 18;

function createManualCardId(sectionId: string): string {
  const entropy =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `manual-${sectionId}-${entropy}`;
}

function createBlankTrend(
  section: HomeTrendSection,
  hub: FallbackImageHub = "home"
): HomeTrend {
  const cardId = createManualCardId(section.id);
  return {
    cardId,
    title: "",
    description: "",
    source: "",
    imageUrl: getCuratedFallbackImageUrl(hub, cardId),
    imageAlt: "",
    slug: cardId,
    addedAt: new Date().toISOString(),
    alternativeImages: [],
    imagePinned: false,
  };
}

export default function EditableTrendSection({
  section,
  hub,
  editScope = "main",
  onSave,
  onCancel,
}: EditableTrendSectionProps) {
  const [trends, setTrends] = useState<HomeTrend[]>([...section.trends]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleTrendChange(index: number, updated: HomeTrend) {
    setTrends((prev) => {
      const next = [...prev];
      next[index] = updated;
      return next;
    });
  }

  function handleRemoveTrend(index: number) {
    setTrends((prev) => prev.filter((_, i) => i !== index));
    // Removing a blank/invalid card may resolve the validation error.
    setError(null);
  }

  function handleMoveTrend(index: number, direction: -1 | 1) {
    setTrends((prev) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
      return next;
    });
  }

  function handleAddBlankCard() {
    if (trends.length >= MAX_TRENDS_PER_SECTION) {
      setError(`Sections can contain at most ${MAX_TRENDS_PER_SECTION} trend cards.`);
      return;
    }
    setError(null);
    setTrends((prev) => [...prev, createBlankTrend(section, hub || "home")]);
  }

  async function handleSave() {
    // Validate: every trend must have a non-empty title and description
    const invalid = trends.find(
      (t) => !t.title.trim() || !t.description.trim()
    );
    if (invalid) {
      setError("Every trend must have a title and description.");
      return;
    }

    setSaving(true);
    setError(null);

    try {
      await onSave({ ...section, trends });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      {/* Edit toolbar */}
      <div className="flex items-center justify-between mb-6 py-3 px-4 bg-primary/5 border border-primary/10">
        <div className="flex items-center gap-2">
          <MaterialIcon name="edit" className="text-lg text-primary/60" />
          <span className="text-[10px] uppercase tracking-widest font-bold text-primary/60">
            Editing — {section.title}
          </span>
        </div>
        <div className="flex items-center gap-3">
          {error && (
            <span className="text-xs text-red-500">{error}</span>
          )}
          <button
            onClick={handleAddBlankCard}
            disabled={saving || trends.length >= MAX_TRENDS_PER_SECTION}
            className="flex items-center gap-1.5 border border-primary/10 text-primary/60 px-3 py-1.5 text-[10px] uppercase tracking-widest font-bold hover:border-primary/30 hover:text-primary transition-colors disabled:opacity-40"
          >
            <MaterialIcon name="add" className="text-sm" />
            Add Blank Card
          </button>
          <button
            onClick={onCancel}
            disabled={saving}
            className="text-[10px] uppercase tracking-widest font-bold text-gray-400 hover:text-primary transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-1.5 bg-primary text-white px-4 py-1.5 text-[10px] uppercase tracking-widest font-bold hover:bg-primary/90 transition-colors disabled:opacity-50"
          >
            <MaterialIcon name="save" className="text-sm" />
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </div>
      </div>

      {/* Editable trend grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-x-10 gap-y-8">
        {trends.map((trend, index) => (
          <div key={trend.cardId || trend.slug} className="min-w-0">
            <div className="mb-2 flex justify-end gap-1">
              <button
                type="button"
                aria-label={`Move ${trend.title || `card ${index + 1}`} up`}
                title="Move up"
                disabled={saving || index === 0}
                onClick={() => handleMoveTrend(index, -1)}
                className="inline-flex h-8 w-8 items-center justify-center border border-primary/10 text-primary/55 hover:border-primary/30 hover:text-primary disabled:cursor-not-allowed disabled:opacity-35"
              >
                <MaterialIcon name="arrow_upward" className="text-base" />
              </button>
              <button
                type="button"
                aria-label={`Move ${trend.title || `card ${index + 1}`} down`}
                title="Move down"
                disabled={saving || index === trends.length - 1}
                onClick={() => handleMoveTrend(index, 1)}
                className="inline-flex h-8 w-8 items-center justify-center border border-primary/10 text-primary/55 hover:border-primary/30 hover:text-primary disabled:cursor-not-allowed disabled:opacity-35"
              >
                <MaterialIcon name="arrow_downward" className="text-base" />
              </button>
            </div>
            <TrendEditCard
              trend={trend}
              variant={section.variant}
              hub={hub}
              editScope={editScope}
              sectionId={section.id}
              onChange={(updated) => handleTrendChange(index, updated)}
              onRemove={() => handleRemoveTrend(index)}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
