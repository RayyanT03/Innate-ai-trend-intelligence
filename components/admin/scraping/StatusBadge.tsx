"use client";

const TIER_COLORS: Record<string, { bg: string; text: string }> = {
  can_collect_now: { bg: "bg-emerald-100", text: "text-emerald-800" },
  full_collect: { bg: "bg-emerald-100", text: "text-emerald-800" },
  partial_collect: { bg: "bg-amber-100", text: "text-amber-800" },
  login_required: { bg: "bg-orange-100", text: "text-orange-800" },
  blocked_or_unclear: { bg: "bg-red-100", text: "text-red-800" },
  special_handling: { bg: "bg-purple-100", text: "text-purple-800" },
  unknown: { bg: "bg-gray-100", text: "text-gray-600" },
};

const VALIDATION_COLORS: Record<string, { bg: string; text: string }> = {
  pass: { bg: "bg-emerald-100", text: "text-emerald-800" },
  warn: { bg: "bg-yellow-100", text: "text-yellow-800" },
  fail: { bg: "bg-red-100", text: "text-red-800" },
  none: { bg: "bg-gray-100", text: "text-gray-500" },
};

interface StatusBadgeProps {
  value: string;
  type?: "tier" | "validation";
}

export default function StatusBadge({ value, type = "tier" }: StatusBadgeProps) {
  const colors = type === "validation"
    ? VALIDATION_COLORS[value] || VALIDATION_COLORS.none
    : TIER_COLORS[value] || TIER_COLORS.unknown;

  const label = value.replace(/_/g, " ");

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-xs font-medium font-body ${colors.bg} ${colors.text}`}
    >
      {label}
    </span>
  );
}
