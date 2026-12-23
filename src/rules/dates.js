const WORLD_START_YEAR = 2077;
const REAL_START_YEAR = 2026;
const WORLD_YEAR_OFFSET = WORLD_START_YEAR - REAL_START_YEAR;
const worldYear = (year) => Math.max(WORLD_START_YEAR, Number(year) + WORLD_YEAR_OFFSET);
const TIME_ZONE = "America/Los_Angeles";
const WORLD_DATE_FORMATTER = new Intl.DateTimeFormat(undefined, { dateStyle: "long", numberingSystem: "latn", timeZone: TIME_ZONE });
const WORLD_DATETIME_FORMATTER = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short", numberingSystem: "latn", timeZone: TIME_ZONE });
const WORLD_TIME_FORMATTER = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZoneName: "short", numberingSystem: "latn", timeZone: TIME_ZONE });
const ISO_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE });
const WALL_FORMATTER = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: TIME_ZONE });
const isDateOnly = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value ?? "").trim());

function parseSourceDate(value) {
  const dateValue = String(value ?? "").trim();
  const date = new Date(isDateOnly(dateValue) ? `${dateValue}T12:00:00Z` : dateValue);
  return Number.isNaN(date.valueOf()) ? null : date;
}

const wallOf = (date) => Object.fromEntries(WALL_FORMATTER.formatToParts(date).filter(({ type }) => type !== "literal").map(({ type, value }) => [type, value]));
const offsetAt = (at) => {
  const { year, month, day, hour, minute } = wallOf(new Date(at));
  return Date.UTC(year, month - 1, day, hour, minute) - at;
};
const inWorldYear = (formatter, date) => formatter.formatToParts(date).map(({ type, value }) => type === "year" ? worldYear(value) : value).join("");

function presentWorldDate(value, formatter) {
  const date = parseSourceDate(value);
  return date && { iso: inWorldYear(ISO_DATE_FORMATTER, date), label: inWorldYear(formatter, date) };
}

export const getTodayIso = () => ISO_DATE_FORMATTER.format(Date.now());
export const isOverdue = (date) => Boolean(date) && date < getTodayIso();
export const daysUntil = (date) => (Date.parse(date) - Date.parse(getTodayIso())) / 86_400_000;
export const toWorldDateInput = (value) => isDateOnly(value) ? `${worldYear(String(value).trim().slice(0, 4))}${String(value).trim().slice(4)}` : "";
export const fromWorldDateInput = (value) => isDateOnly(value) ? normalizeWorldInput(value).replace(/^\d{4}/, (year) => Number(year) - WORLD_YEAR_OFFSET) : null;

export const getWorldFiscalYear = () => worldYear(wallOf(new Date()).year);

export function normalizeWorldInput(value) {
  return String(value ?? "").trim().replace(/^(\d{4})-/, (match, year) => {
    const entered = Number(year);
    if (entered >= WORLD_START_YEAR) return match;
    const current = Number(wallOf(new Date()).year);
    return `${worldYear(entered >= REAL_START_YEAR && entered <= current + 1 ? entered : current)}-`;
  });
}

const getWorldDatePresentation = (value) => presentWorldDate(value, WORLD_DATE_FORMATTER);
export const getWorldDateTimePresentation = (value) => presentWorldDate(value, WORLD_DATETIME_FORMATTER);
export const getWorldStampPresentation = (value) => isDateOnly(value) ? getWorldDatePresentation(value) : getWorldDateTimePresentation(value);
export const getWorldDateLabel = (value, fallback = value ?? "") => getWorldDatePresentation(value)?.label ?? fallback;
export const getWorldDateTimeLabel = (value, fallback = value ?? "") => getWorldDateTimePresentation(value)?.label ?? fallback;
export const getWorldTimeLabel = (value) => presentWorldDate(value, WORLD_TIME_FORMATTER)?.label ?? value;

export const olderThan = (value, days) => Date.now() - Date.parse(value) > days * 86_400_000;

const RELATIVE_FORMATTER = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const SPANS = [["day", 86_400_000], ["hour", 3_600_000], ["minute", 60_000]];
export function getRelativeLabel(value) {
  const date = parseSourceDate(value);
  if (!date) return "";
  if (isDateOnly(value)) return RELATIVE_FORMATTER.format(daysUntil(value), "day");
  const delta = date - Date.now();
  const [unit, size] = SPANS.find(([, span]) => Math.abs(delta) >= span) ?? SPANS.at(-1);
  return RELATIVE_FORMATTER.format(Math.round(delta / size), unit);
}

export function toWorldInput(value) {
  const date = parseSourceDate(value);
  if (!date) return "";
  const { year, month, day, hour, minute } = wallOf(date);
  return `${worldYear(year)}-${month}-${day}T${hour}:${minute}`;
}

export function fromWorldInput(value) {
  const [year, month, day, hour, minute] = normalizeWorldInput(value).split(/\D/).map(Number);
  const wall = Date.UTC(year - WORLD_YEAR_OFFSET, month - 1, day, hour, minute);
  const time = new Date(wall - offsetAt(wall - offsetAt(wall))).toISOString();
  if (toWorldInput(time) !== normalizeWorldInput(value).slice(0, 16)) throw new Error("Choose a valid Pacific date and time.");
  return time;
}

export const byDay = (rows, stampOf) => [...Map.groupBy(rows, (row) => getWorldDateLabel(stampOf(row)))].map(([label, day]) => ({ label, rows: day }));
export const weekLater = (value) => value ? toWorldInput(new Date(Date.parse(fromWorldInput(value)) + 7 * 86_400_000).toISOString()).slice(0, 10) + value.slice(10) : "";
export const fromWorldInputKeeping = (value, original) => !value ? null : original && toWorldInput(original) === normalizeWorldInput(value) ? original : fromWorldInput(value);
