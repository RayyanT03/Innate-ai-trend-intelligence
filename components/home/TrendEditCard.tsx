"use client";

import { useRef, useState } from "react";
import ImagePicker from "./ImagePicker";
import CitationLinks from "@/components/shared/CitationLinks";
import type { CitationMetadata, HomeTrend, SectionVariant, TrendImage } from "@/types/home";
import {
  getCuratedFallbackImagePool,
  getCuratedFallbackImageUrl,
} from "@/lib/fallback-images";
import { sourceUrlWarning } from "@/lib/source-url-validation";

interface TrendEditCardProps {
  trend: HomeTrend;
  variant: SectionVariant;
  hub?: "home" | "beauty";
  editScope?: "main" | "personal";
  sectionId?: string;
  onChange: (updated: HomeTrend) => void;
  onRemove?: () => void;
}

export default function TrendEditCard({
  trend,
  variant,
  hub,
  editScope = "main",
  sectionId,
  onChange,
  onRemove,
}: TrendEditCardProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  function updateField<K extends keyof HomeTrend>(field: K, value: HomeTrend[K]) {
    onChange({ ...trend, [field]: value });
  }

  async function handleUpload(file: File) {
    if (!hub || !sectionId || !trend.cardId) {
      setUploadError("Save or refresh this section before uploading a photo.");
      return;
    }

    setUploading(true);
    setUploadError(null);
    try {
      const form = new FormData();
      form.set("hub", hub);
      form.set("sectionId", sectionId);
      form.set("cardId", trend.cardId);
      form.set("file", file);
      const response = await fetch("/api/uploads/trend-image", {
        method: "POST",
        body: form,
      });
      const data = (await response.json()) as {
        error?: string;
        imageUrl?: string;
        image?: TrendImage;
      };
      if (!response.ok || !data.imageUrl) {
        throw new Error(data.error || "Upload failed");
      }
      const uploadedImage =
        data.image || {
          imageUrl: data.imageUrl,
          originUrl: data.imageUrl,
          provider: "manual-upload",
        };
      onChange({
        ...trend,
        imageUrl: data.imageUrl,
        imagePinned: true,
        alternativeImages: [
          uploadedImage,
          ...(trend.alternativeImages || []).filter(
            (image) => image.imageUrl !== data.imageUrl
          ),
        ],
      });
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  const inputBase =
    "w-full bg-transparent border border-primary/10 focus:border-primary/30 focus:outline-none px-2 py-1 transition-colors";
  const fallbackHub = hub || "home";
  const curatedFallback = getCuratedFallbackImageUrl(
    fallbackHub,
    trend.cardId || trend.slug || trend.title
  );
  const imageFallbackSources = [
    curatedFallback,
    ...getCuratedFallbackImagePool(fallbackHub),
  ].filter((src, index, arr) => Boolean(src) && arr.indexOf(src) === index);
  const imageScopeCopy =
    editScope === "main"
      ? "Card images saved here update the main hub and are visible to every user."
      : "Card images saved here stay in your personal hub and are not shown to other users.";

  return (
    <div
      data-trend-edit-card={trend.cardId || trend.slug}
      className={`relative ${
        variant === "tinted"
          ? "bg-white p-4 border border-primary/5"
          : variant === "retailer"
          ? "border border-gray-100 p-6 bg-white shadow-sm"
          : ""
      }`}
    >
      {/* Unsaved indicator */}
      <div className="absolute -top-2 -right-2 w-3 h-3 rounded-full bg-clay" title="Unsaved changes" />

      {/* Remove card (clears blank/invalid cards so validation is never a dead end) */}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          title="Remove this card"
          className="absolute top-1 right-1 z-10 flex items-center gap-1 bg-white/90 border border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700 px-2 py-1 text-[9px] uppercase tracking-widest font-bold transition-colors"
        >
          <span aria-hidden>&times;</span>
          Remove
        </button>
      )}

      {/* Image picker (replaces static SafeImage) */}
      <div className="mb-4">
        <ImagePicker
          currentUrl={trend.imageUrl}
          alternatives={trend.alternativeImages || []}
          onSelect={(url) => onChange({ ...trend, imageUrl: url, imagePinned: true })}
          alt={trend.imageAlt}
          fallbackSources={imageFallbackSources}
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void handleUpload(file);
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="text-[9px] uppercase tracking-widest font-bold text-primary/60 hover:text-primary border border-primary/10 px-2 py-1 disabled:opacity-50"
          >
            {uploading ? "Uploading..." : "Upload Card Photo"}
          </button>
          {trend.mainImageUrl && trend.mainImageUrl !== trend.imageUrl && (
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...trend,
                  imageUrl: trend.mainImageUrl || trend.imageUrl,
                  imagePinned: false,
                })
              }
              className="text-[9px] uppercase tracking-widest font-bold text-primary/45 hover:text-primary"
            >
              Use Main Photo
            </button>
          )}
          {uploadError && (
            <span className="text-[10px] text-red-600">{uploadError}</span>
          )}
        </div>
        <p className="mt-2 text-[10px] leading-snug text-primary/45">
          {imageScopeCopy}
        </p>
      </div>

      {/* Title */}
      <div className="mb-2">
        <label className="text-[9px] uppercase tracking-widest text-gray-400 font-bold block mb-1">
          Title
        </label>
        <input
          type="text"
          value={trend.title}
          onChange={(e) => updateField("title", e.target.value)}
          className={`${inputBase} font-display text-lg text-primary`}
        />
      </div>

      {/* Source */}
      <div className="mb-2">
        <label className="text-[9px] uppercase tracking-widest text-gray-400 font-bold block mb-1">
          Source
        </label>
        <input
          type="text"
          value={trend.source}
          onChange={(e) => updateField("source", e.target.value)}
          className={`${inputBase} text-xs text-gray-400`}
        />
      </div>

      {/* Description */}
      <div className="mb-2">
        <label className="text-[9px] uppercase tracking-widest text-gray-400 font-bold block mb-1">
          Description
        </label>
        <textarea
          value={trend.description}
          onChange={(e) => updateField("description", e.target.value)}
          rows={3}
          className={`${inputBase} text-sm text-gray-600 leading-relaxed resize-none`}
        />
      </div>

      {/* Source URL (if available) */}
      <div className="mb-2">
        <label className="text-[9px] uppercase tracking-widest text-gray-400 font-bold block mb-1">
          Source URL
        </label>
        <input
          type="url"
          value={trend.sourceUrl || ""}
          onChange={(e) => updateField("sourceUrl", e.target.value || undefined)}
          placeholder="https://..."
          className={`${inputBase} text-xs text-gray-500`}
        />
        {sourceUrlWarning(trend.sourceUrl) && (
          <p className="mt-1 text-[10px] text-amber-600 flex items-center gap-1">
            <span aria-hidden>⚠</span>
            {sourceUrlWarning(trend.sourceUrl)}
          </p>
        )}
      </div>

      {/* Citation links (clickable, verifiable) */}
      <CitationLinks
        sourceUrl={trend.sourceUrl}
        citationUrls={trend.citationUrls}
        citationMetadata={trend.citationMetadata}
        verifiedAt={trend.sourceVerifiedAt}
        resolveDates={Boolean(hub && sectionId)}
        onMetadataResolved={(metadata: CitationMetadata[]) =>
          onChange({ ...trend, citationMetadata: metadata })
        }
      />

      {/* Variant-specific fields */}
      {variant === "mindset" && (
        <div className="mb-2">
          <label className="text-[9px] uppercase tracking-widest text-gray-400 font-bold block mb-1">
            Badge
          </label>
          <input
            type="text"
            value={trend.badge || ""}
            onChange={(e) => updateField("badge", e.target.value || undefined)}
            className={`${inputBase} text-xs`}
          />
        </div>
      )}

      {variant === "retailer" && (
        <>
          <div className="mb-2">
            <label className="text-[9px] uppercase tracking-widest text-gray-400 font-bold block mb-1">
              Quote
            </label>
            <input
              type="text"
              value={trend.quote || ""}
              onChange={(e) => updateField("quote", e.target.value || undefined)}
              className={`${inputBase} text-xs italic`}
            />
          </div>
          <div className="mb-2">
            <label className="text-[9px] uppercase tracking-widest text-gray-400 font-bold block mb-1">
              Status
            </label>
            <input
              type="text"
              value={trend.status || ""}
              onChange={(e) => updateField("status", e.target.value || undefined)}
              className={`${inputBase} text-xs`}
            />
          </div>
        </>
      )}
    </div>
  );
}
