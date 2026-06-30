import type { ReactNode } from "react";
import type { StatusTone } from "@/lib/scraping-status";

const TONE_CLASSES: Record<StatusTone, string> = {
  success: "bg-emerald-100 text-emerald-800",
  info: "bg-blue-100 text-blue-800",
  warning: "bg-amber-100 text-amber-800",
  danger: "bg-red-100 text-red-800",
  neutral: "bg-gray-100 text-gray-600",
};

const DOT_CLASSES: Record<StatusTone, string> = {
  success: "bg-emerald-500",
  info: "bg-blue-500",
  warning: "bg-amber-500",
  danger: "bg-red-500",
  neutral: "bg-gray-400",
};

interface BadgeProps {
  tone?: StatusTone;
  size?: "xs" | "sm";
  /** Material Symbols icon name rendered before the label. */
  icon?: string;
  /** Render a small status dot before the label (alternative to icon). */
  dot?: boolean;
  title?: string;
  className?: string;
  children: ReactNode;
}

export default function Badge({
  tone = "neutral",
  size = "sm",
  icon,
  dot = false,
  title,
  className = "",
  children,
}: BadgeProps) {
  const sizeClasses = size === "xs" ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-xs";
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 font-medium font-body whitespace-nowrap ${sizeClasses} ${TONE_CLASSES[tone]} ${className}`}
    >
      {icon && (
        <span aria-hidden className={`material-symbols-outlined ${size === "xs" ? "text-[12px]" : "text-[14px]"}`}>
          {icon}
        </span>
      )}
      {dot && <span className={`h-1.5 w-1.5 shrink-0 ${DOT_CLASSES[tone]}`} aria-hidden />}
      {children}
    </span>
  );
}
