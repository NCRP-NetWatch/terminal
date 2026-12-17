const WORLD_YEAR_OFFSET = 51;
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
const inWorldYear = (formatter, date) => formatter.formatToParts(date).map(({ type, value }) => type === "year" ? Number(value) + WORLD_YEAR_OFFSET : value).join("");

function presentWorldDate(value, formatter) {
  const date = parseSourceDate(value);
  return date && { iso: inWorldYear(ISO_DATE_FORMATTER, date), label: inWorldYear(formatter, date) };
}

export const getTodayIso = () => ISO_DATE_FORMATTER.format(new Date());
const shiftYear = (value, years) => isDateOnly(value) ? `${Number(String(value).trim().slice(0, 4)) + years}${String(value).trim().slice(4)}` : "";
export const toWorldDateInput = (value) => shiftYear(value, WORLD_YEAR_OFFSET);
export const fromWorldDateInput = (value) => shiftYear(value, -WORLD_YEAR_OFFSET) || null;

export const getWorldFiscalYear = () => Number(ISO_DATE_FORMATTER.format(new Date()).slice(0, 4)) + WORLD_YEAR_OFFSET;

const getWorldDatePresentation = (value) => presentWorldDate(value, WORLD_DATE_FORMATTER);
export const getWorldDateTimePresentation = (value) => presentWorldDate(value, WORLD_DATETIME_FORMATTER);
export const getWorldStampPresentation = (value) => isDateOnly(value) ? getWorldDatePresentation(value) : getWorldDateTimePresentation(value);
export const getWorldDateLabel = (value, fallback = value ?? "") => getWorldDatePresentation(value)?.label ?? fallback;
export const getWorldDateTimeLabel = (value, fallback = value ?? "") => getWorldDateTimePresentation(value)?.label ?? fallback;
export const getWorldTimeLabel = (value) => presentWorldDate(value, WORLD_TIME_FORMATTER)?.label ?? value;

const RELATIVE_FORMATTER = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const SPANS = [["day", 86_400_000], ["hour", 3_600_000], ["minute", 60_000]];
export function getRelativeLabel(value, now = Date.now()) {
  const date = parseSourceDate(value);
  if (!date) return "";
  const delta = date - now;
  const [unit, size] = SPANS.find(([, span]) => Math.abs(delta) >= span) ?? SPANS.at(-1);
  return RELATIVE_FORMATTER.format(Math.round(delta / size), unit);
}

export function toWorldInput(value) {
  const date = parseSourceDate(value);
  if (!date) return "";
  const { year, month, day, hour, minute } = wallOf(date);
  return `${Number(year) + WORLD_YEAR_OFFSET}-${month}-${day}T${hour}:${minute}`;
}

export function fromWorldInput(value) {
  const [year, month, day, hour, minute] = String(value).split(/\D/).map(Number);
  const wall = Date.UTC(year - WORLD_YEAR_OFFSET, month - 1, day, hour, minute);
  return new Date(wall - offsetAt(wall - offsetAt(wall))).toISOString();
}

export const fromWorldInputKeeping = (value, original) => !value ? null : original && toWorldInput(original) === value ? original : fromWorldInput(value);
