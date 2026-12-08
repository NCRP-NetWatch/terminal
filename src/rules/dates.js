const WORLD_YEAR_OFFSET = 51;
const TIME_ZONE = "America/Los_Angeles";
const WORLD_DATE_FORMATTER = new Intl.DateTimeFormat(undefined, { dateStyle: "long", numberingSystem: "latn", timeZone: TIME_ZONE });
const WORLD_DATETIME_FORMATTER = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short", numberingSystem: "latn", timeZone: TIME_ZONE });
const WORLD_TIME_FORMATTER = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZoneName: "short", numberingSystem: "latn", timeZone: TIME_ZONE });
const ISO_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE });
const isDateOnly = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value ?? "").trim());

function parseSourceDate(value) {
  const dateValue = String(value ?? "").trim();
  const date = new Date(isDateOnly(dateValue) ? `${dateValue}T12:00:00Z` : dateValue);
  return Number.isNaN(date.valueOf()) ? null : date;
}

const inWorldYear = (formatter, date) => formatter.formatToParts(date).map(({ type, value }) => type === "year" ? Number(value) + WORLD_YEAR_OFFSET : value).join("");

function presentWorldDate(value, formatter) {
  const date = parseSourceDate(value);
  return date && { iso: inWorldYear(ISO_DATE_FORMATTER, date), label: inWorldYear(formatter, date) };
}

export const getWorldFiscalYear = () => Number(ISO_DATE_FORMATTER.format(new Date()).slice(0, 4)) + WORLD_YEAR_OFFSET;

const getWorldDatePresentation = (value) => presentWorldDate(value, WORLD_DATE_FORMATTER);
export const getWorldDateTimePresentation = (value) => presentWorldDate(value, WORLD_DATETIME_FORMATTER);
export const getWorldStampPresentation = (value) => isDateOnly(value) ? getWorldDatePresentation(value) : getWorldDateTimePresentation(value);
export const getWorldDateLabel = (value, fallback = value ?? "") => getWorldDatePresentation(value)?.label ?? fallback;
export const getWorldTimeLabel = (value) => presentWorldDate(value, WORLD_TIME_FORMATTER)?.label ?? value;
