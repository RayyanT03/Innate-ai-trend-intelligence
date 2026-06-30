import type { ReactNode } from "react";

interface CardProps {
  /** Optional header title; renders a header row when provided. */
  title?: ReactNode;
  /** Material Symbols icon name shown before the title. */
  icon?: string;
  /** Right-aligned header actions. */
  actions?: ReactNode;
  /** Set false when children manage their own padding (e.g. tables). */
  padding?: boolean;
  className?: string;
  children: ReactNode;
}

export default function Card({
  title,
  icon,
  actions,
  padding = true,
  className = "",
  children,
}: CardProps) {
  return (
    <div className={`bg-white border border-gray-100 shadow-sm ${className}`}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-gray-100">
          <div className="flex items-center gap-2 min-w-0">
            {icon && (
              <span aria-hidden className="material-symbols-outlined text-primary text-[20px]">{icon}</span>
            )}
            {typeof title === "string" ? (
              <h2 className="font-display text-lg text-primary truncate">{title}</h2>
            ) : (
              title
            )}
          </div>
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
      )}
      <div className={padding ? "p-5" : ""}>{children}</div>
    </div>
  );
}
