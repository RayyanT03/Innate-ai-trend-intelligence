"use client";

import { useEffect, useRef, useState } from "react";

interface CopyButtonProps {
  value: string;
  /** Accessible label; defaults to "Copy". */
  label?: string;
  className?: string;
}

export default function CopyButton({ value, label = "Copy", className = "" }: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  return (
    <button
      type="button"
      aria-label={copied ? "Copied" : label}
      title={copied ? "Copied" : label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => setCopied(false), 1500);
        } catch {
          // Clipboard unavailable (e.g. insecure context) — ignore.
        }
      }}
      className={`inline-flex items-center text-gray-400 hover:text-primary transition-colors align-middle ${className}`}
    >
      <span aria-hidden className={`material-symbols-outlined text-[14px] ${copied ? "text-emerald-600" : ""}`}>
        {copied ? "check" : "content_copy"}
      </span>
    </button>
  );
}
