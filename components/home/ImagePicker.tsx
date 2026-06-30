"use client";

import SafeImage from "@/components/shared/SafeImage";
import type { TrendImage } from "@/types/home";

interface ImagePickerProps {
  currentUrl: string;
  alternatives: TrendImage[];
  onSelect: (url: string) => void;
  alt?: string;
  fallbackSources?: string[];
}

function getDomain(url: string): string {
  try {
    return new URL(url).hostname.replace("www.", "");
  } catch {
    return "";
  }
}

export default function ImagePicker({
  currentUrl,
  alternatives,
  onSelect,
  alt,
  fallbackSources = [],
}: ImagePickerProps) {
  const uniqueFallbackSources = fallbackSources.filter(
    (src, index, arr) => Boolean(src) && arr.indexOf(src) === index
  );
  const displayUrl = currentUrl || uniqueFallbackSources[0] || "";
  const displayFallbackSources = uniqueFallbackSources.filter(
    (src) => src !== displayUrl
  );
  const shouldUnoptimizeDisplay =
    displayUrl.startsWith("http") || displayUrl.endsWith(".svg");

  // Always make the current/primary image a selectable option so the "top
  // image slot" can be re-selected after trying an alternative (and so the
  // picker is never a dead display when a card has no alternatives yet).
  const options: TrendImage[] = [];
  const seenUrls = new Set<string>();
  if (currentUrl) {
    options.push({
      imageUrl: currentUrl,
      originUrl: currentUrl,
      provider: "current",
    });
    seenUrls.add(currentUrl);
  }
  for (const img of alternatives || []) {
    if (img?.imageUrl && !seenUrls.has(img.imageUrl)) {
      options.push(img);
      seenUrls.add(img.imageUrl);
    }
  }

  if (options.length === 0) {
    return (
      <div>
        <div className="standard-aspect overflow-hidden mb-2 bg-gray-50 relative">
          <SafeImage
            src={displayUrl}
            fallbackSources={displayFallbackSources}
            alt={alt || ""}
            fill
            unoptimized={shouldUnoptimizeDisplay}
            fallbackText={alt}
            className="w-full h-full object-cover"
          />
        </div>
        <p className="text-[9px] uppercase tracking-widest text-gray-400 font-bold">
          Upload a photo to set this card&apos;s image
        </p>
      </div>
    );
  }

  return (
    <div>
      {/* Current image (larger preview) */}
      <div className="standard-aspect overflow-hidden mb-2 bg-gray-50 relative">
        <SafeImage
          src={displayUrl}
          fallbackSources={displayFallbackSources}
          alt={alt || ""}
          fill
          unoptimized={shouldUnoptimizeDisplay}
          fallbackText={alt}
          className="w-full h-full object-cover"
        />
      </div>

      {/* Label */}
      <label className="text-[9px] uppercase tracking-widest text-gray-400 font-bold block mb-1.5">
        Choose Image ({options.length} option{options.length === 1 ? "" : "s"})
      </label>

      {/* Thumbnail strip */}
      <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-thin">
        {options.map((img, i) => {
          const isSelected = img.imageUrl === currentUrl;
          const isCurrentPrimary = i === 0 && img.imageUrl === currentUrl;
          const domain = getDomain(img.originUrl || img.imageUrl);

          return (
            <button
              key={`${img.imageUrl}-${i}`}
              onClick={() => onSelect(img.imageUrl)}
              className={`flex-shrink-0 group relative ${
                isSelected
                  ? "ring-2 ring-primary ring-offset-1"
                  : "ring-1 ring-gray-200 hover:ring-primary/50"
              } transition-all`}
              title={img.originUrl || img.imageUrl}
            >
              <div className="w-16 h-16 relative overflow-hidden bg-gray-50">
                <SafeImage
                  src={img.imageUrl}
                  alt={isCurrentPrimary ? "Current image" : `Alternative ${i}`}
                  fill
                  unoptimized
                  className="object-cover"
                />
              </div>
              <span className="absolute bottom-0 inset-x-0 bg-black/60 text-white text-[7px] px-1 py-0.5 truncate text-center">
                {isCurrentPrimary ? "Current" : domain || "image"}
              </span>
              {isSelected && (
                <div className="absolute top-0 right-0 w-4 h-4 bg-primary text-white flex items-center justify-center">
                  <span className="material-symbols-outlined text-[10px]">check</span>
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
