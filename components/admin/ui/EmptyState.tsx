import type { ReactNode } from "react";

interface EmptyStateProps {
  /** Material Symbols icon name. */
  icon: string;
  title: string;
  description?: string;
  action?: ReactNode;
}

export default function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="bg-white p-10 shadow-sm border border-gray-100 text-center">
      <span aria-hidden className="material-symbols-outlined text-gray-300 text-[48px]">{icon}</span>
      <p className="text-gray-700 font-body text-sm font-medium mt-2">{title}</p>
      {description && <p className="text-gray-400 font-body text-xs mt-1">{description}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
