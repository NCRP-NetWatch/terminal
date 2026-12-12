const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const eddies = (formatter) => (value) => `€$${formatter.format(Number(value) || 0)}`;

export const formatEddies = eddies(new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }));
export const formatCents = eddies(new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
export const formatCount = (value) => (Number(value) || 0).toLocaleString("en-US");
export const formatList = (values) => new Intl.ListFormat("en").format(values);
export const clipText = (text, length) => text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text;
export const foldText = (value) => String(value ?? "").trim().toLowerCase();
export const titleCase = (code) => `${code[0].toUpperCase()}${code.slice(1).toLowerCase()}`;
export const slugOf = (value) => foldText(value).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const asOptions = (values) => values.map((value) => ({ value, label: value }));
export const toOptions = (entries) => entries.map(({ id, label }) => ({ value: id, label }));
export const choices = (entries) => entries.map(([value, label, tone]) => ({ value, label, tone }));
export const recordCode = (prefix, number) => `${prefix}-${String(number).padStart(3, "0")}`;
export const sumOf = (rows, valueOf) => rows.reduce((total, row) => total + valueOf(row), 0);
export const agentLabel = (name) => name || "Unknown agent";
export const personLabel = (name) => name || "Unnamed agent";
export const noneShown = (noun, total, notice) => notice || `No ${noun} ${total ? "match this view" : "recorded"}.`;

export function textMatcher(query) {
  const needle = foldText(query);
  return (values) => !needle || values.some((value) => foldText(value).includes(needle));
}

export function compareText(a, b) {
  return collator.compare(String(a ?? ""), String(b ?? ""));
}

export function normalizeCode(value) {
  return String(value ?? "").trim().toUpperCase();
}

export function plural(count, singular, pluralForm = `${singular}s`) {
  return `${formatCount(count)} ${count === 1 ? singular : pluralForm}`;
}

export function sortByControl(rows, controlValue, { numericFields = [], valueOf = {}, tiebreak } = {}) {
  const [field, order] = String(controlValue).split("-");
  const direction = order === "desc" ? -1 : 1;
  const numeric = numericFields.includes(field);
  const read = valueOf[field] ?? ((row) => row[field]);
  return [...rows].sort((a, b) => {
    const comparison = numeric
      ? (Number(read(a)) || 0) - (Number(read(b)) || 0)
      : compareText(read(a), read(b));
    return comparison ? comparison * direction : tiebreak?.(a, b) ?? 0;
  });
}
