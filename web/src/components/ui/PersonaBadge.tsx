// src/components/ui/PersonaBadge.tsx
// Persona identity badge: emoji glyph + label, accent-tinted. Resolves display
// from the client-safe PERSONA_UI map (never imports personas.ts / voiceIdFor).
import { personaUIForSpeaker } from "@/lib/uiPersonas";

export type PersonaBadgeProps = {
  /** The segment's `speaker` string, e.g. 'RJ Anchor'. */
  speaker: string;
  size?: "sm" | "md";
  /** Show the emoji glyph (default true). */
  withEmoji?: boolean;
  className?: string;
};

export function PersonaBadge({
  speaker,
  size = "md",
  withEmoji = true,
  className = "",
}: PersonaBadgeProps) {
  const ui = personaUIForSpeaker(speaker);
  const accent = ui?.accent ?? "#e03f4f";
  const label = ui?.label ?? speaker;
  const dims =
    size === "sm" ? "text-xs px-2 py-0.5 gap-1.5" : "text-sm px-2.5 py-1 gap-2";

  return (
    <span
      className={`inline-flex items-center rounded-sm border font-medium ${dims} ${className}`}
      style={{
        color: accent,
        borderColor: `${accent}55`,
        background: `${accent}14`,
      }}
    >
      {withEmoji && ui?.emoji ? (
        <span aria-hidden>{ui.emoji}</span>
      ) : (
        <span
          aria-hidden
          className="inline-block h-2 w-2 rounded-full"
          style={{ background: accent }}
        />
      )}
      {label}
    </span>
  );
}
