"use client";

import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md";

const VARIANT_CLASSES: Record<Variant, string> = {
  primary:
    "bg-primary text-white hover:bg-primary-forest disabled:hover:bg-primary border border-primary hover:border-primary-forest",
  secondary:
    "bg-white text-primary border border-gray-300 hover:border-primary hover:bg-cream-light",
  ghost: "bg-transparent text-gray-600 border border-transparent hover:text-primary hover:bg-cream",
  danger: "bg-red-700 text-white border border-red-700 hover:bg-red-800 hover:border-red-800",
};

const SIZE_CLASSES: Record<Size, string> = {
  sm: "px-3 py-1.5 text-xs",
  md: "px-4 py-2 text-sm",
};

const BASE_CLASSES =
  "inline-flex items-center justify-center gap-1.5 font-body font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  /** Material Symbols icon name. */
  icon?: string;
  loading?: boolean;
  children?: ReactNode;
}

export default function Button({
  variant = "secondary",
  size = "md",
  icon,
  loading = false,
  disabled,
  className = "",
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={`${BASE_CLASSES} ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
    >
      {loading ? (
        <span aria-hidden className="material-symbols-outlined animate-spin text-[16px]">progress_activity</span>
      ) : (
        icon && <span aria-hidden className="material-symbols-outlined text-[16px]">{icon}</span>
      )}
      {children}
    </button>
  );
}

interface LinkButtonProps {
  href: string;
  variant?: Variant;
  size?: Size;
  icon?: string;
  className?: string;
  children: ReactNode;
}

export function LinkButton({
  href,
  variant = "secondary",
  size = "md",
  icon,
  className = "",
  children,
}: LinkButtonProps) {
  return (
    <Link
      href={href}
      className={`${BASE_CLASSES} ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
    >
      {icon && <span aria-hidden className="material-symbols-outlined text-[16px]">{icon}</span>}
      {children}
    </Link>
  );
}
