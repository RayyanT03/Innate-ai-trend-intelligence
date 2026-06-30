import type { ReactNode } from "react";

interface StatCardProps {
  /** Material Symbols icon name. */
  icon: string;
  label: string;
  /** Primary value — rendered large in the display face. */
  value: ReactNode;
  /** Secondary row, typically a wrap of Badges. */
  sub?: ReactNode;
  tone?: "default" | "warning" | "danger";
  testId?: string;
  className?: string;
}

const TONE_CLASSES: Record<NonNullable<StatCardProps["tone"]>, string> = {
  default: "border-gray-100 bg-white",
  warning: "border-amber-200 bg-amber-50/40",
  danger: "border-red-200 bg-red-50/40",
};

const VALUE_TONE: Record<NonNullable<StatCardProps["tone"]>, string> = {
  default: "text-primary",
  warning: "text-amber-700",
  danger: "text-red-700",
};

export default function StatCard({
  icon,
  label,
  value,
  sub,
  tone = "default",
  testId,
  className = "",
}: StatCardProps) {
  return (
    <div className={`p-4 shadow-sm border ${TONE_CLASSES[tone]} ${className}`} data-testid={testId}>
      <div className="flex items-center gap-2 mb-2">
        <span aria-hidden className="material-symbols-outlined text-primary text-[18px]">{icon}</span>
        <span className="text-[11px] uppercase tracking-wider text-gray-400 font-body">{label}</span>
      </div>
      <div className={`font-display text-xl leading-tight ${VALUE_TONE[tone]}`}>{value}</div>
      {sub && <div className="flex flex-wrap items-center gap-1 mt-2">{sub}</div>}
    </div>
  );
}
