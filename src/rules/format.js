const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const eddies = (formatter) => (value) => `€$${formatter.format(Number(value) || 0)}`;

export const formatEddies = eddies(new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }));
export const formatCents = eddies(new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
export const foldText = (value) => String(value ?? "").trim().toLocaleLowerCase();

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
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export function sortByControl(rows, controlValue, { numericFields = [], tiebreak } = {}) {
  const [field, order] = String(controlValue).split("-");
  const direction = order === "desc" ? -1 : 1;
  const numeric = numericFields.includes(field);
  return [...rows].sort((a, b) => {
    const comparison = numeric
      ? (Number(a[field]) || 0) - (Number(b[field]) || 0)
      : compareText(a[field], b[field]);
    return comparison ? comparison * direction : tiebreak?.(a, b) ?? 0;
  });
}
