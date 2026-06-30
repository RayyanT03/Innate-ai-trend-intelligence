import type { ReactNode } from "react";

interface ExpanderProps {
  /** Summary label shown in the collapsed row. */
  label: ReactNode;
  /** Material Symbols icon name shown before the label. */
  icon?: string;
  defaultOpen?: boolean;
  testId?: string;
  className?: string;
  children: ReactNode;
}

/**
 * Styled native `<details>` disclosure — no JS state, keyboard accessible,
 * and trivially assertable in tests.
 */
export default function Expander({
  label,
  icon,
  defaultOpen = false,
  testId,
  className = "",
  children,
}: ExpanderProps) {
  return (
    <details
      open={defaultOpen}
      data-testid={testId}
      className={`group border border-gray-200 bg-cream-light/40 ${className}`}
    >
      <summary className="flex items-center gap-2 px-4 py-2.5 cursor-pointer select-none text-sm font-body text-gray-600 hover:text-primary transition-colors list-none [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="material-symbols-outlined text-[18px] transition-transform group-open:rotate-90">
          chevron_right
        </span>
        {icon && <span aria-hidden className="material-symbols-outlined text-[18px]">{icon}</span>}
        <span className="font-medium">{label}</span>
      </summary>
      <div className="px-4 pb-4 pt-1 border-t border-gray-100">{children}</div>
    </details>
  );
}
