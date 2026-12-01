import { formatEddies, normalizeCode } from "./format.js";

const CASE_KIND_LIST = ["CASE_OPENED", "CASE_CLOSED", "FINDING", "EVIDENCE", "PURSUIT", "ASSOCIATE", "SANCTION"];
export const NOTE_KINDS = Object.freeze(Object.fromEntries(["NOTE", "TRACE", "EDIT", ...CASE_KIND_LIST].map((kind) => [kind, kind])));
export const CASE_KINDS = new Set(CASE_KIND_LIST);

const BARE_TRACE = /^Trace recorded \(\+\d+\)\.?$/i;

export function normalizeNotes(value) {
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

export function getVisibleNotes(notes) {
  const standard = notes.filter((note) => !CASE_KINDS.has(note.kind));
  const content = standard.filter((note) => !isLogNote(note));
  return content.length ? content : standard;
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

export const SANCTIONS = Object.freeze({ WARNING: "Warning", FINE: "Fine", AUDIT_CHAIR: "Audit Chair" });
export const SANCTION_OPTIONS = Object.entries(SANCTIONS).map(([value, label]) => ({ value, label }));
export const FINE_RANGE = Object.freeze({ min: 200, max: 100000 });
export const FINE_LABEL = `Fine (${formatEddies(FINE_RANGE.min)}–${formatEddies(FINE_RANGE.max)})`;
export const MAX_TRACE_BATCH = 30;
export const NOTE_MAX_LENGTH = 1000;

export const RUNNER_FIELDS = Object.freeze({
  name: Object.freeze({ name: "name", label: "Name", maxLength: 100 }),
  affiliation: Object.freeze({ name: "affiliation", label: "Affiliation", maxLength: 120 }),
  status: Object.freeze({ name: "status", label: "Status", type: "select" })
});

export function describeSanction(sanction, amount) {
  const label = SANCTIONS[sanction] ?? "Sanction";
  return sanction === "FINE" ? `${label} · ${formatEddies(amount)}` : label;
}

export function validateSanction({ sanction, amount, reason }) {
  if (!sanction) return null;
  if (!SANCTIONS[sanction]) return { field: "sanction", message: "Choose a listed sanction." };
  const fine = Number(amount);
  if (sanction === "FINE" && !(Number.isInteger(fine) && fine >= FINE_RANGE.min && fine <= FINE_RANGE.max)) {
    return { field: "amount", message: `Fines must be a whole amount from ${formatEddies(FINE_RANGE.min)} to ${formatEddies(FINE_RANGE.max)}.` };
  }
  return String(reason ?? "").trim() ? null : { field: "reason", message: "Write the reason for the sanction." };
}
