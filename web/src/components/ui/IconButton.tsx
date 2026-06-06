// src/components/ui/IconButton.tsx
// Square-ish (reduced-radius) icon button used in transport + toolbars.
import type { ButtonHTMLAttributes, ReactNode } from "react";

export type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  children: ReactNode;
  /** Accessible label (icon-only buttons need this). */
  label: string;
  size?: "sm" | "md" | "lg";
  /** 'accent' = pink->amber gradient fill (primary play button). */
  variant?: "ghost" | "solid" | "accent";
  active?: boolean;
};

export function IconButton({
  children,
  label,
  size = "md",
  variant = "ghost",
  active = false,
  className = "",
  ...rest
}: IconButtonProps) {
  const dims =
    size === "lg"
      ? "h-12 w-12 text-lg"
      : size === "sm"
        ? "h-8 w-8 text-sm"
        : "h-10 w-10 text-base";

  const variantCls =
    variant === "accent"
      ? "bg-[#e03f4f] text-[#fffaf0] border-transparent"
      : variant === "solid"
        ? "bg-[#e03f4f]/10 text-ink border-hairline"
        : "bg-transparent text-ink-dim border-hairline hover:text-ink hover:bg-[#e03f4f]/[0.06]";

  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={`inline-flex items-center justify-center rounded-sm border transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${dims} ${variantCls} ${active ? "ring-1 ring-accent-pink/60" : ""} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
