// src/lib/risk.ts
// CLIENT-SAFE risk helpers. In the minimal TWO-COLOR theme every risk level
// collapses to the single red (#E03F4F); risk is conveyed by LABEL, not hue.

import type { RiskLevel } from "./types";

/** The single accent red. All risk levels share it (2-color rule). */
export function riskColor(_level?: RiskLevel | null): string {
  return "#e03f4f";
}

/** Risk-ambient washes are removed in the 2-color theme. */
export function riskAmbientClass(_level?: RiskLevel | null): string {
  return "";
}

/** Human label for a risk level (this is how risk is differentiated now). */
export function riskLabel(level: RiskLevel | undefined | null): string {
  switch (level) {
    case "low":
      return "Low risk";
    case "medium":
      return "Medium risk";
    case "high":
      return "High risk";
    default:
      return "Unknown risk";
  }
}
