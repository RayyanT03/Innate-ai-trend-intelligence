"use client";

interface SegmentOption<T extends string> {
  value: T;
  label: string;
  /** Material Symbols icon name. */
  icon?: string;
}

interface SegmentedControlProps<T extends string> {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Accessible label for the group. */
  label?: string;
  className?: string;
}

export default function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  className = "",
}: SegmentedControlProps<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`inline-flex border border-gray-300 bg-white ${className}`}
    >
      {options.map((option, index) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-body font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
              index > 0 ? "border-l border-gray-300" : ""
            } ${
              active
                ? "bg-primary text-white"
                : "bg-white text-gray-600 hover:text-primary hover:bg-cream"
            }`}
          >
            {option.icon && (
              <span aria-hidden className="material-symbols-outlined text-[14px]">{option.icon}</span>
            )}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
