const WORLD_YEAR_OFFSET = 51;
const WORLD_DATE_FORMATTER = new Intl.DateTimeFormat(undefined, { dateStyle: "long", timeZone: "UTC" });
const WORLD_DATETIME_FORMATTER = new Intl.DateTimeFormat(undefined, { dateStyle: "long", timeStyle: "short", timeZone: "UTC" });

function parseSourceDate(value) {
  const dateValue = String(value ?? "").trim();
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(dateValue) ? `${dateValue}T12:00:00Z` : dateValue);
  return Number.isNaN(date.valueOf()) ? null : date;
}

function presentWorldDate(value, formatter, isoLength) {
  const sourceDate = parseSourceDate(value);
  if (!sourceDate) return null;
  const worldDate = new Date(sourceDate);
  worldDate.setUTCFullYear(sourceDate.getUTCFullYear() + WORLD_YEAR_OFFSET);
  return { iso: worldDate.toISOString().slice(0, isoLength), label: formatter.format(worldDate) };
}

export function getWorldFiscalYear(realDate = new Date()) {
  const date = realDate instanceof Date ? realDate : new Date(realDate);
  if (Number.isNaN(date.valueOf())) return null;
  return date.getFullYear() + WORLD_YEAR_OFFSET;
}

export const getWorldDatePresentation = (value) => presentWorldDate(value, WORLD_DATE_FORMATTER, 10);
export const getWorldDateTimePresentation = (value) => presentWorldDate(value, WORLD_DATETIME_FORMATTER);

export function getWorldDateSortValue(value) {
  return parseSourceDate(value)?.valueOf() ?? null;
}
