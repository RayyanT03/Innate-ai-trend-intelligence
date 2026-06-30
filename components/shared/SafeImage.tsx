"use client";

import Image, { type ImageProps } from "next/image";
import { useState } from "react";

interface SafeImageProps extends Omit<ImageProps, "onError"> {
  fallbackText?: string;
  fallbackSources?: string[];
}

export default function SafeImage({
  fallbackText,
  fallbackSources = [],
  alt,
  className,
  ...props
}: SafeImageProps) {
  const [error, setError] = useState(false);
  const [sourceIndex, setSourceIndex] = useState(0);

  const sourceCandidates =
    typeof props.src === "string"
      ? [props.src, ...fallbackSources].filter(
          (src, index, arr) =>
            typeof src === "string" &&
            src.trim().length > 0 &&
            arr.indexOf(src) === index
        )
      : [];
  const resolvedSrc =
    sourceCandidates.length > 0 ? sourceCandidates[sourceIndex] : props.src;

  if (error) {
    return (
      <div
        className={`flex items-center justify-center bg-gray-100 text-gray-400 ${className ?? ""}`}
        style={props.fill ? { position: "absolute", inset: 0 } : { width: props.width, height: props.height }}
      >
        <div className="text-center px-4">
          <span className="material-symbols-outlined text-3xl block mb-1">image</span>
          <span className="text-[10px] uppercase tracking-widest font-bold">
            {fallbackText || alt || "Image"}
          </span>
        </div>
      </div>
    );
  }

  // Auto-set unoptimized for URLs that should be fetched directly.
  const isExternal =
    typeof resolvedSrc === "string" && /^https?:\/\//.test(resolvedSrc);
  const isSvg = typeof resolvedSrc === "string" && resolvedSrc.endsWith(".svg");
  const isUpload = typeof resolvedSrc === "string" && resolvedSrc.startsWith("/uploads/");
  const { unoptimized: _explicitUnopt, ...restProps } = props;
  const shouldUnoptimize = isExternal || isSvg || isUpload || _explicitUnopt;

  return (
    <Image
      alt={alt}
      className={className}
      onError={() => {
        if (
          sourceCandidates.length > 0 &&
          sourceIndex < sourceCandidates.length - 1
        ) {
          setSourceIndex((current) => current + 1);
          return;
        }
        setError(true);
      }}
      {...restProps}
      src={resolvedSrc}
      unoptimized={shouldUnoptimize}
    />
  );
}
