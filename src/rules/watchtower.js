import { asOptions, choices, foldText, formatCount, formatEddies, normalizeCode, plural, sumOf, titleCase } from "./format.js";
import { fromWorldInput, getWorldDateTimePresentation, getWorldStampPresentation } from "./dates.js";
import { ENTRY_LIMIT } from "./markdown.js";

export const NOTE_KINDS = Object.freeze(Object.fromEntries(["NOTE", "TRACE", "EDIT", "SANCTION"].map((kind) => [kind, kind])));
export const MEMBER_ROLE = "MEMBER";

export function normalizeNotes(value, kinds = NOTE_KINDS) {
  return (Array.isArray(value) ? value : [])
    .filter((note) => typeof note === "object" && note !== null)
    .map((note) => ({
      kind: kinds[note.kind] ? note.kind : NOTE_KINDS.NOTE,
      text: String(note.text ?? "").trim(),
      author: note.author ?? "",
      by: note.by,
      addedAt: note.addedAt ?? "",
      details: note.details && typeof note.details === "object" ? note.details : {}
    }))
    .filter((note) => note.text);
}

export function isLogNote(note) {
  return note.kind === NOTE_KINDS.EDIT || (note.kind === NOTE_KINDS.TRACE && !traceText(note));
}

const traceRoute = (codes, { method, relay }) => method ? [codes.label("method", method) ?? method, relay && `via ${relay}`].filter(Boolean).join(" ") : "";

export const prepareTargets = (rows, codes) => rows.map((row) => {
  const notes = normalizeNotes(row.notes).map((note) => ({ ...note, route: traceRoute(codes, note.details), provenance: provenanceOf(note.details, codes) }));
  const traceNotes = notes.filter((note) => note.kind === NOTE_KINDS.TRACE);
  const lastTrace = traceNotes.at(-1) ?? (row.last_trace && { kind: NOTE_KINDS.TRACE, text: "", addedAt: row.last_trace.addedAt, details: row.last_trace, route: traceRoute(codes, row.last_trace) });
  return { ...row, notes, serving: Boolean(row.personnel) && isNetWatch(row.affiliation), roleLabel: codes.label("role", row.role) ?? "", traceNotes, lastTrace, openCases: row.cases ?? [], written: notes.filter((note) => note.kind !== NOTE_KINDS.SANCTION && !isLogNote(note)) };
});

const bySortOrder = (a, b) => a.sort_order - b.sort_order;

export const offered = (keep) => (entry) => !entry.retired || [keep].flat().includes(entry.value ?? entry.code);

export function createCodeBook(rows = []) {
  const sets = new Map();
  for (const { category, code, label, tone, sort_order, retired_at } of [...rows].sort(bySortOrder)) {
    if (!sets.has(category)) sets.set(category, new Map());
    sets.get(category).set(code, { value: code, label, tone, order: sort_order, retired: Boolean(retired_at) });
  }
  const get = (category, code) => sets.get(category)?.get(code);
  const all = (category) => [...sets.get(category)?.values() ?? []];
  return { get, all, of: (category, code) => get(category, code) ?? { label: code ? titleCase(code) : "—" }, label: (category, code) => get(category, code)?.label, list: (category, keep) => all(category).filter(offered(keep)) };
}

export function createStatusRegistry(rows = []) {
  const list = [...rows].sort(bySortOrder).map((status) => ({ ...status, retired: Boolean(status.retired_at) }));
  const byCode = new Map(list.map((status) => [status.code, status]));
  const get = (code) => byCode.get(normalizeCode(code));
  return {
    list,
    active: list.filter((status) => !status.retired),
    get,
    toneOf: (code) => get(code)?.tone,
    defaultCode: list.find((status) => status.is_default)?.code ?? "",
    options: (keep) => asOptions(list.filter(offered(keep)).map((status) => status.code))
  };
}

export const ACCESS_POINT = "ACCESS_POINT";
export const ARREST = "ARREST";
const VALUE_KINDS = Object.freeze({
  amount: { describe: formatEddies, format: formatEddies, label: (charge) => charge.label, placeholder: "€$ amount", total: (charge) => `${charge.label}s assessed` },
  minutes: { describe: (minutes) => plural(Number(minutes), "minute"), format: formatCount, label: () => "Minutes in prison", placeholder: "Minutes", total: () => "Time in prison" }
});
export const VALUE_FIELDS = Object.freeze(Object.keys(VALUE_KINDS));
export const VALUE_CHOICES = choices([["", "Nothing"], ["amount", "An amount in eddies"], ["minutes", "Minutes in prison"]]);
const valueField = (charge) => {
  const kind = VALUE_KINDS[charge.value_key];
  return { name: charge.value_key, label: `${kind.label(charge)} (${kind.format(charge.value_min)}–${kind.format(charge.value_max)})`, rangeLabel: `${kind.format(charge.value_min)}–${kind.format(charge.value_max)}`, type: "number", inputMode: "numeric", min: charge.value_min, max: charge.value_max, step: 1, placeholder: kind.placeholder };
};
export const MAX_TRACE_BATCH = 30;
const NOTE_MAX_LENGTH = 1000;

export const reportedAffiliation = (note) => note.details.affiliation ?? "";

export const DEEP_DIVE = "DEEP_DIVE";
export const traceMeta = (note) => [reportedAffiliation(note) && `Reported affiliation: ${reportedAffiliation(note)}`, note.route, ...note.provenance?.meta ?? []].filter(Boolean).join(" · ");

export const TARGET_FIELDS = Object.freeze({
  name: Object.freeze({ name: "name", label: "Name", maxLength: 100, list: "watchtowerTargetSuggestions" }),
  affiliation: Object.freeze({ name: "affiliation", label: "Affiliation", maxLength: 120, list: "watchtowerAffiliationSuggestions" }),
  role: Object.freeze({ name: "role", label: "Group role", type: "select" }),
  status: Object.freeze({ name: "status", label: "Status", type: "select" })
});
export const noteField = (label, options) => ({ name: "text", label, type: "textarea", maxLength: NOTE_MAX_LENGTH, rich: true, ...options });
export const entryField = (label, options) => noteField(label, { rows: 6, maxLength: ENTRY_LIMIT, ...options });
export function revisionOf(notes) {
  const note = notes.findLast((entry) => entry.details?.document);
  return note ? `Revised by ${note.author || "Unknown agent"} · ${getWorldStampPresentation(note.addedAt)?.label ?? note.addedAt}` : "";
}

export const UNSETTLED = new Set(["UNVERIFIED", "DISPUTED"]);
export function disciplineField(codes, text, value = []) {
  const options = codes.list("discipline", value);
  return options.length ? [{ name: "disciplines", label: "Intelligence disciplines", type: "checkboxes", value, hint: text("discipline"), options: options.map((option) => ({ ...option, hint: text(`discipline.${option.value.toLowerCase()}`) })) }] : [];
}
export const disciplineLabels = (codes, values = []) => values.map((code) => codes.of("discipline", code).label);
export const provenanceFields = (codes, text) => [
  { name: "reliability", label: "Reliability", type: "select", options: codes.list("reliability") },
  { name: "source", label: "Source", maxLength: 200, placeholder: "Who or what supplied this" },
  { name: "occurred", label: "When it happened (Pacific)", type: "datetime-local" },
  ...disciplineField(codes, text)
];
export const readProvenance = ({ reliability, source, occurred, disciplines }) => ({ reliability, source: source || null, occurred: occurred ? fromWorldInput(occurred) : null, disciplines });
export function provenanceOf(details, codes) {
  const reliability = details.reliability && codes.of("reliability", details.reliability);
  const occurred = details.occurred && (getWorldDateTimePresentation(details.occurred)?.label ?? details.occurred);
  return { reliability, meta: [disciplineLabels(codes, details.disciplines).join(", "), occurred && `Happened ${occurred}`, details.source && `Source: ${details.source}`].filter(Boolean) };
}

export function describeSanction(sanction, details = {}, charges) {
  const label = charges?.get(sanction)?.label ?? (sanction ? titleCase(sanction) : "Sanction");
  const key = VALUE_FIELDS.find((name) => details[name] != null && details[name] !== "");
  return key ? `${label} · ${VALUE_KINDS[key].describe(details[key])}` : label;
}

export function createChargeBook(rows = []) {
  const list = [...rows].sort(bySortOrder).map((row) => ({ ...row, retired: Boolean(row.retired_at), field: row.value_key ? valueField(row) : null }));
  const get = (code) => list.find((charge) => charge.code === code);
  const forMethod = (method) => list.filter((charge) => !charge.retired && (!method || !charge.method || charge.method === method));
  const book = {
    list,
    get,
    forMethod,
    options: (method) => forMethod(method).map(({ code, label }) => ({ value: code, label })),
    describe: (code, details) => describeSanction(code, details, book),
    read: (values) => Object.fromEntries(VALUE_FIELDS.map((name) => [name, get(values.sanction)?.value_key === name ? Number(values[name]) : null])),
    totals: (notes) => list.filter(({ field }) => field).map((charge) => {
      const matching = notes.filter((note) => note.details.sanction === charge.code);
      const sum = sumOf(matching, (note) => Number(note.details[charge.value_key]) || 0);
      return { label: VALUE_KINDS[charge.value_key].total(charge), value: sum ? VALUE_KINDS[charge.value_key].describe(sum) : "—", meta: matching.length ? plural(matching.length, charge.label.toLowerCase()) : "" };
    }),
    validate({ sanction, reason, ...values }) {
      if (!sanction) return null;
      const charge = get(sanction);
      if (!charge) return { field: "sanction", message: "Choose a listed sanction." };
      const value = Number(values[charge.value_key]);
      if (charge.field && !(Number.isInteger(value) && value >= charge.value_min && value <= charge.value_max)) return { field: charge.value_key, message: `Enter ${charge.field.label} as a whole number.` };
      return !charge.reason_required || String(reason ?? "").trim() ? null : { field: "reason", message: "Write the reason for the sanction." };
    }
  };
  return book;
}

const UNKNOWN_AFFILIATIONS = new Set(["", "unknown", "unk", "unkown", "none", "n/a"]);
export const isNetWatch = (affiliation) => foldText(affiliation) === "netwatch";
export const isKnownAffiliation = (value) => !UNKNOWN_AFFILIATIONS.has(foldText(value).replace(/\?$/, ""));
export const needsAgreement = (status, affiliation) => Boolean(status?.requires_agreement) && !isNetWatch(affiliation);
const TRACE_PREFIX = /^Trace recorded \(\+\d+\)\.?\s*/i;
export const traceText = (note) => note.text.replace(TRACE_PREFIX, "");
export const traceBody = (note) => traceText(note) || "No notes recorded with this trace.";
