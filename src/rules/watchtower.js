import { formatCount, formatEddies, normalizeCode, plural } from "./format.js";

const CASE_KIND_LIST = ["CASE_OPENED", "CASE_CLOSED", "FINDING", "EVIDENCE", "PURSUIT", "ASSOCIATE", "SANCTION"];
export const NOTE_KINDS = Object.freeze(Object.fromEntries(["NOTE", "TRACE", "EDIT", ...CASE_KIND_LIST].map((kind) => [kind, kind])));
export const CASE_KINDS = new Set(CASE_KIND_LIST);

const BARE_TRACE = /^Trace recorded \(\+\d+\)\.?$/i;

function normalizeNotes(value) {
  return (Array.isArray(value) ? value : [])
    .filter((note) => typeof note === "object" && note !== null)
    .map((note) => ({
      kind: NOTE_KINDS[note.kind] ? note.kind : NOTE_KINDS.NOTE,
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
export const caseCode = (number) => `CASE-${String(number).padStart(3, "0")}`;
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

export const prepareTargets = (rows) => rows.map((row) => {
  const notes = normalizeNotes(row.notes);
  return { ...row, notes, openCases: getCases(notes).filter((item) => item.open), written: notes.filter((note) => !CASE_KINDS.has(note.kind) && !isLogNote(note)) };
});

export function createStatusRegistry(rows = []) {
  const list = [...rows].sort((a, b) => a.sort_order - b.sort_order);
  const byCode = new Map(list.map((status) => [status.code, status]));
  const get = (code) => byCode.get(normalizeCode(code));
  return {
    list,
    get,
    toneOf: (code) => get(code)?.tone,
    defaultCode: list.find((status) => status.is_default)?.code ?? "",
    options: () => list.map((status) => ({ value: status.code, label: status.code }))
  };
}

const SANCTIONS = Object.freeze({ WARNING: "Warning", FINE: "Fine", ARREST: "Arrest" });
export const SANCTION_OPTIONS = Object.entries(SANCTIONS).map(([value, label]) => ({ value, label }));
const rangeField = (name, label, placeholder, min, max, format) => ({ name, label: `${label} (${format(min)}–${format(max)})`, type: "number", inputMode: "numeric", min, max, step: 1, placeholder });
export const SANCTION_VALUES = Object.freeze([
  { sanction: "FINE", total: "Fines assessed", describe: formatEddies, field: rangeField("amount", "Fine", "€$ amount", 200, 100000, formatEddies) },
  { sanction: "ARREST", total: "Time in prison", describe: (minutes) => plural(Number(minutes), "minute"), field: rangeField("minutes", "Minutes in prison", "Minutes", 1, 1440, formatCount) }
]);
export const MAX_TRACE_BATCH = 30;
export const NOTE_MAX_LENGTH = 1000;

export const TARGET_FIELDS = Object.freeze({
  name: Object.freeze({ name: "name", label: "Name", maxLength: 100, list: "watchtowerTargetSuggestions" }),
  affiliation: Object.freeze({ name: "affiliation", label: "Affiliation", maxLength: 120, list: "watchtowerAffiliationSuggestions" }),
  status: Object.freeze({ name: "status", label: "Status", type: "select" })
});

const valueOf = (sanction) => SANCTION_VALUES.find((entry) => entry.sanction === sanction);

export function describeSanction(sanction, details) {
  const { describe, field } = valueOf(sanction) ?? {};
  const label = SANCTIONS[sanction] ?? "Sanction";
  return details[field?.name] ? `${label} · ${describe(details[field.name])}` : label;
}

export const sanctionTotals = (notes) => SANCTION_VALUES.map(({ sanction, total, describe, field }) => {
  const matching = notes.filter((note) => note.details.sanction === sanction);
  const sum = matching.reduce((all, note) => all + (Number(note.details[field.name]) || 0), 0);
  return { label: total, value: sum ? describe(sum) : "—", meta: matching.length ? plural(matching.length, SANCTIONS[sanction].toLowerCase()) : "" };
});

export const readSanctionValues = (values) => Object.fromEntries(SANCTION_VALUES.map(({ sanction, field: { name } }) => [name, sanction === values.sanction ? Number(values[name]) : null]));

export function validateSanction({ sanction, reason, ...values }) {
  if (!sanction) return null;
  if (!SANCTIONS[sanction]) return { field: "sanction", message: "Choose a listed sanction." };
  const { field } = valueOf(sanction) ?? {};
  const value = Number(values[field?.name]);
  if (field && !(Number.isInteger(value) && value >= field.min && value <= field.max)) return { field: field.name, message: `Enter ${field.label} as a whole number.` };
  return String(reason ?? "").trim() ? null : { field: "reason", message: "Write the reason for the sanction." };
}
