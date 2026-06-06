// src/components/ui/Chip.tsx
// Inline colored chip for files / risk / personas. Used in broadcast summaries
// to color-code references (design-direction.md: "inline colored chips").
import type { ReactNode } from "react";
import type { RiskLevel } from "@/lib/types";
import { riskColor, riskLabel } from "@/lib/risk";
import { personaAccent } from "@/lib/uiPersonas";

type ChipVariant = "file" | "risk" | "persona";

export type ChipProps = {
  variant: ChipVariant;
  children?: ReactNode;
  /** For variant='risk': the level (also sets default label if no children). */
  level?: RiskLevel;
  /** For variant='persona': the speaker label (resolves accent from PERSONA_UI). */
  speaker?: string;
  /** Override the dot/accent color. */
  color?: string;
  className?: string;
  title?: string;
};

/** A small accent color applied as a left dot + tinted border/background. */
export function Chip({
  variant,
  children,
  level,
  speaker,
  color,
  className = "",
  title,
}: ChipProps) {
  const accent =
    color ??
    (variant === "risk"
      ? riskColor(level)
      : variant === "persona"
        ? personaAccent(speaker ?? "")
        : "#e03f4f"); // single red (2-color theme)

  const label =
    children ?? (variant === "risk" ? riskLabel(level) : speaker ?? "");

  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 align-baseline text-xs font-medium ${className}`}
      style={{
        color: accent,
        borderColor: `${accent}55`,
        background: `${accent}1a`,
      }}
    >
      {variant === "file" ? (
        <span className="font-mono opacity-90">{label}</span>
      ) : (
        <>
          <span
            className="inline-block h-1.5 w-1.5 rounded-full"
            style={{ background: accent }}
          />
          {label}
        </>
      )}
    </span>
  );
}
