import { formatEddies, normalizeCode } from "../format.js";

export function createStatusRegistry(rows = []) {
  const list = [...rows].sort((a, b) => a.sort_order - b.sort_order);
  const byCode = new Map(list.map((status) => [status.code, status]));
  const get = (code) => byCode.get(normalizeCode(code));
  return {
    list,
    get,
    toneOf: (code) => get(code)?.tone ?? "",
    defaultCode: list.find((status) => status.is_default)?.code ?? "",
    options: () => list.map((status) => ({ value: status.code, label: status.code }))
  };
}

export const SANCTIONS = Object.freeze({
  WARNING: { label: "Warning", minTraces: 1 },
  FINE: { label: "Fine", minTraces: 2 },
  AUDIT_CHAIR: { label: "Audit Chair", minTraces: 3 }
});
export const FINE_RANGE = Object.freeze({ min: 200, max: 100000 });
export const MAX_TRACE_BATCH = 30;
export const NOTE_MAX_LENGTH = 1000;

export const RUNNER_FIELDS = Object.freeze({
  name: Object.freeze({ name: "name", label: "Name", maxLength: 100 }),
  affiliation: Object.freeze({ name: "affiliation", label: "Affiliation", maxLength: 120 }),
  status: Object.freeze({ name: "status", label: "Status", type: "select" })
});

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
