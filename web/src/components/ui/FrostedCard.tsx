// src/components/ui/FrostedCard.tsx
// Flat card (2-color theme): faint red-tint surface + red hairline border, rounded
// (globals.css .frosted / .frosted-strong). No translucency/blur.
import type { ReactNode } from "react";

export type FrostedCardProps = {
  children: ReactNode;
  /** 'strong' = darker, heavier blur (use for the On-Air panels over ambient bg). */
  variant?: "default" | "strong";
  className?: string;
  /** Optional padding shorthand; pass false to manage padding yourself. */
  padded?: boolean;
};

export function FrostedCard({
  children,
  variant = "default",
  className = "",
  padded = true,
}: FrostedCardProps) {
  const base = variant === "strong" ? "frosted-strong" : "frosted";
  const pad = padded ? "p-5" : "";
  return <div className={`${base} ${pad} ${className}`}>{children}</div>;
}
