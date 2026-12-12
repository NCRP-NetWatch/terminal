import { asOptions, choices, formatCount, formatEddies, normalizeCode, plural, recordCode, sumOf } from "./format.js";

const CASE_KIND_LIST = ["CASE_OPENED", "CASE_CLOSED", "FINDING", "EVIDENCE", "PURSUIT", "ASSOCIATE", "SANCTION"];
export const NOTE_KINDS = Object.freeze(Object.fromEntries(["NOTE", "TRACE", "EDIT", ...CASE_KIND_LIST].map((kind) => [kind, kind])));
export const CASE_KINDS = new Set(CASE_KIND_LIST);
export const MEMBER_ROLE = "MEMBER";

const BARE_TRACE = /^Trace recorded \(\+\d+\)\.?$/i;

export function normalizeNotes(value, kinds = NOTE_KINDS) {
  return (Array.isArray(value) ? value : [])
    .filter((note) => typeof note === "object" && note !== null)
    .map((note) => ({
      kind: kinds[note.kind] ? note.kind : NOTE_KINDS.NOTE,
      text: String(note.text ?? "").trim(),
      author: note.author ?? "",
      addedAt: note.addedAt ?? "",
      details: note.details && typeof note.details === "object" ? note.details : {}
    }))
    .filter((note) => note.text);
}

export function isLogNote(note) {
  return note.kind === NOTE_KINDS.EDIT || (note.kind === NOTE_KINDS.TRACE && BARE_TRACE.test(note.text));
}

const caseNumberOf = (note) => Number(note.details.case) || null;
export const caseCode = (number) => recordCode("CASE", number);
export const caseCodeOf = (note) => caseNumberOf(note) ? caseCode(caseNumberOf(note)) : "";

export function getCases(notes) {
  const cases = [];
  for (const note of notes) {
    if (note.kind === NOTE_KINDS.CASE_OPENED) {
      cases.push({ number: caseNumberOf(note) ?? cases.length + 1, open: true, openedAt: note.addedAt, lead: note.author, grounds: Array.isArray(note.details.grounds) ? note.details.grounds : [], summary: note.text });
    } else if (note.kind === NOTE_KINDS.CASE_CLOSED) {
      const closed = cases.find((item) => item.number === caseNumberOf(note)) ?? cases.at(-1);
      if (closed) Object.assign(closed, { open: false, closedAt: note.addedAt, closedBy: note.author, disposition: note.text });
    }
  }
  return cases;
}

export const caseState = (item) => `${caseCode(item.number)} ${item.open ? "open" : "closed"}`;

const traceRoute = (codes, { method, relay }) => method ? [codes.label("method", method) ?? method, relay && `via ${relay}`].filter(Boolean).join(" ") : "";

export const prepareTargets = (rows, codes) => rows.map((row) => {
  const notes = normalizeNotes(row.notes).map((note) => ({ ...note, route: traceRoute(codes, note.details) }));
  return { ...row, notes, roleLabel: codes.label("role", row.role) ?? "", traceNotes: notes.filter((note) => note.kind === NOTE_KINDS.TRACE), openCases: getCases(notes).filter((item) => item.open), written: notes.filter((note) => !CASE_KINDS.has(note.kind) && !isLogNote(note)) };
});

const bySortOrder = (a, b) => a.sort_order - b.sort_order;

export function createCodeBook(rows = []) {
  const sets = new Map();
  for (const { category, code, label, tone, sort_order } of [...rows].sort(bySortOrder)) {
    if (!sets.has(category)) sets.set(category, new Map());
    sets.get(category).set(code, { value: code, label, tone, order: sort_order });
  }
  const get = (category, code) => sets.get(category)?.get(code);
  return { get, label: (category, code) => get(category, code)?.label, list: (category) => [...sets.get(category)?.values() ?? []] };
}

export function createStatusRegistry(rows = []) {
  const list = [...rows].sort(bySortOrder);
  const byCode = new Map(list.map((status) => [status.code, status]));
  const get = (code) => byCode.get(normalizeCode(code));
  return {
    list,
    get,
    toneOf: (code) => get(code)?.tone,
    defaultCode: list.find((status) => status.is_default)?.code ?? "",
    options: () => asOptions(list.map((status) => status.code))
  };
}

const SANCTIONS = Object.freeze({ WARNING: "Warning", FINE: "Fine", ARREST: "Arrest", ZAP: "Zap", FLATLINE: "Flatline" });
const DIVE_SANCTIONS = Object.freeze(["ZAP", "FLATLINE"]);
export const SANCTION_OPTIONS = choices(Object.entries(SANCTIONS));
const rangeField = (name, label, placeholder, min, max, format) => ({ name, label: `${label} (${format(min)}–${format(max)})`, type: "number", inputMode: "numeric", min, max, step: 1, placeholder });
export const SANCTION_VALUES = Object.freeze([
  { sanction: "FINE", total: "Fines assessed", describe: formatEddies, field: rangeField("amount", "Fine", "€$ amount", 200, 100000, formatEddies) },
  { sanction: "ARREST", total: "Time in prison", describe: (minutes) => plural(Number(minutes), "minute"), field: rangeField("minutes", "Minutes in prison", "Minutes", 1, 1440, formatCount) }
]);
export const MAX_TRACE_BATCH = 30;
const NOTE_MAX_LENGTH = 1000;

export const reportedAffiliation = (note) => note.details.affiliation ?? "";

export const DEEP_DIVE = "DEEP_DIVE";
export const traceMeta = (note) => [reportedAffiliation(note) && `Reported affiliation: ${reportedAffiliation(note)}`, note.route].filter(Boolean).join(" · ");

export const TARGET_FIELDS = Object.freeze({
  name: Object.freeze({ name: "name", label: "Name", maxLength: 100, list: "watchtowerTargetSuggestions" }),
  affiliation: Object.freeze({ name: "affiliation", label: "Affiliation", maxLength: 120, list: "watchtowerAffiliationSuggestions" }),
  role: Object.freeze({ name: "role", label: "Group role", type: "select" }),
  status: Object.freeze({ name: "status", label: "Status", type: "select" })
});
export const noteField = (label, options) => ({ name: "text", label, type: "textarea", maxLength: NOTE_MAX_LENGTH, ...options });

const valueOf = (sanction) => SANCTION_VALUES.find((entry) => entry.sanction === sanction);

export function sanctionsFor(method) {
  const options = SANCTION_OPTIONS.filter(({ value }) => DIVE_SANCTIONS.includes(value) === (method === DEEP_DIVE));
  return { options, values: SANCTION_VALUES.filter(({ sanction }) => options.some(({ value }) => value === sanction)) };
}

export function describeSanction(sanction, details) {
  const { describe, field } = valueOf(sanction) ?? {};
  const label = SANCTIONS[sanction] ?? "Sanction";
  return details[field?.name] ? `${label} · ${describe(details[field.name])}` : label;
}

export const sanctionTotals = (notes) => SANCTION_VALUES.map(({ sanction, total, describe, field }) => {
  const matching = notes.filter((note) => note.details.sanction === sanction);
  const sum = sumOf(matching, (note) => Number(note.details[field.name]) || 0);
  return { label: total, value: sum ? describe(sum) : "—", meta: matching.length ? plural(matching.length, SANCTIONS[sanction].toLowerCase()) : "" };
});

export const readSanctionValues = (values) => Object.fromEntries(SANCTION_VALUES.map(({ sanction, field: { name } }) => [name, sanction === values.sanction ? Number(values[name]) : null]));

export function validateSanction({ sanction, reason, ...values }) {
  if (!sanction) return null;
  if (!SANCTIONS[sanction]) return { field: "sanction", message: "Choose a listed sanction." };
  const { field } = valueOf(sanction) ?? {};
  const value = Number(values[field?.name]);
  if (field && !(Number.isInteger(value) && value >= field.min && value <= field.max)) return { field: field.name, message: `Enter ${field.label} as a whole number.` };
  return DIVE_SANCTIONS.includes(sanction) || String(reason ?? "").trim() ? null : { field: "reason", message: "Write the reason for the sanction." };
}
