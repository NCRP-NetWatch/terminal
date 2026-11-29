import { formatEddies } from "../format.js";

export const RUNNER_STATUSES = Object.freeze({
  HOSTILE: "hostile",
  DANGEROUS: "hostile",
  MONITORED: "monitored",
  NEUTRAL: "neutral",
  CONTAINED: "contained"
});

export const STATUS_TONES = Object.freeze({
  hostile: "danger",
  monitored: "warning",
  contained: "case",
  neutral: "neutral"
});

export function getRunnerStatus(status) {
  return RUNNER_STATUSES[String(status ?? "").trim().toUpperCase()] ?? "";
}

export const SANCTIONS = Object.freeze({
  WARNING: { label: "Warning", minTraces: 1 },
  FINE: { label: "Fine", minTraces: 2 },
  AUDIT_CHAIR: { label: "Audit Chair", minTraces: 3 }
});
export const FINE_RANGE = Object.freeze({ min: 200, max: 100000 });
export const MAX_TRACE_BATCH = 30;

export function describeSanction(sanction, amount) {
  const label = SANCTIONS[sanction]?.label ?? "Sanction";
  return sanction === "FINE" ? `${label} · ${formatEddies(amount)}` : label;
}

export function getSanctionTier(traces) {
  const count = Math.max(0, Math.trunc(Number(traces) || 0));
  return {
    count,
    tier: count >= 3 ? "Third or later" : count === 2 ? "Second" : count === 1 ? "First" : "No confirmed traces",
    allowed: Object.entries(SANCTIONS)
      .filter(([, sanction]) => count >= sanction.minTraces)
      .map(([value, sanction]) => ({ value, label: sanction.label }))
  };
}

export function validateSanction({ sanction, amount }, traceCount) {
  if (!sanction) return "";
  const rule = SANCTIONS[sanction];
  if (!rule) return "Choose a listed sanction.";
  if (traceCount < rule.minTraces) {
    return `${rule.label} needs ${rule.minTraces} confirmed traces; this would be trace ${traceCount}.`;
  }
  if (sanction === "FINE") {
    const value = Number(amount);
    if (!Number.isInteger(value) || value < FINE_RANGE.min || value > FINE_RANGE.max) {
      return `Fines must be a whole amount from ${formatEddies(FINE_RANGE.min)} to ${formatEddies(FINE_RANGE.max)}.`;
    }
  }
  return "";
}
