import { formTab, imageTab } from "../../ui/dossier.js";
import { isProtected, protectedField } from "../../ui/classification.js";
import { showField } from "../../ui/forms.js";
import { getWorldStampPresentation } from "../../rules/dates.js";
import { titleCase } from "../../rules/format.js";
import { excerpt } from "../../rules/markdown.js";
import { PROTECTED_NOTE } from "../../rules/classification.js";
import { MEMBER_ROLE, NOTE_KINDS, TARGET_FIELDS, VALUE_FIELDS, entryField, isLogNote, needsAgreement, noteField, provenanceFields, readProvenance, traceBody, traceMeta, traceText } from "../../rules/watchtower.js";

const kindLabel = (kind) => kind === NOTE_KINDS.EDIT ? "Record edit" : titleCase(kind);

export function traceLog(notes, charges) {
  const sanctionAt = new Map(notes.filter((note) => note.kind === NOTE_KINDS.SANCTION).map((note) => [note.addedAt, note]));
  const paired = new Set(notes.filter((note) => note.kind === NOTE_KINDS.TRACE).map((note) => sanctionAt.get(note.addedAt)).filter(Boolean));
  return notes.filter((note) => !paired.has(note)).map((note) => {
    const trace = note.kind === NOTE_KINDS.TRACE;
    const sanction = trace ? sanctionAt.get(note.addedAt) : note.kind === NOTE_KINDS.SANCTION && note;
    const charged = sanction && charges.describe(sanction.details.sanction, sanction.details);
    return { ...note, ...(trace && { text: traceBody(note) }), title: trace ? ["Trace", charged].filter(Boolean).join(" · ") : charged || [kindLabel(note.kind), note.provenance.reliability?.label].filter(Boolean).join(" · "), meta: traceMeta(note), tone: sanction ? "warning" : isLogNote(note) ? "log" : undefined };
  });
}

const noteTab = (codes, actions, text) => formTab("note", "Add note", "Add note", { fields: [entryField("Note", { required: true }), ...provenanceFields(codes, text), protectedField(PROTECTED_NOTE, "file")], onSubmit: ({ text, ...values }) => actions.onAddEntry(NOTE_KINDS.NOTE, text, readProvenance(values), isProtected(values)) });

export const traceOptions = (row) => row.traceNotes.toReversed().map((note) => ({ value: note.addedAt, label: [getWorldStampPresentation(note.addedAt)?.label ?? note.addedAt, excerpt(traceText(note) || "No notes", 60)].join(" · ") }));

function referTab(row, grounds, actions, text) {
  const traces = traceOptions(row);
  return formTab("refer", "Refer", "Refer for investigation", {
    note: text("watchtower.target.refer"),
    fields: [
      { name: "trace", label: "Originating trace", type: "select", value: traces[0]?.value ?? "", options: [...traces, { value: "", label: "No single trace" }], wide: true },
      { name: "grounds", label: "Grounds", type: "checkboxes", options: grounds, required: true },
      noteField("Reason", { required: true })
    ],
    onSubmit: actions.onRefer
  });
}

function agreementField(row, statuses, agreements) {
  if (!statuses.list.some((status) => status.requires_agreement)) return {};
  return {
    field: { name: "agreement", label: "Protective agreement", type: "select", value: row.agreement_id ? String(row.agreement_id) : "", options: [{ value: "", label: agreements.length ? "Choose an agreement in force" : "No agreement in force" }, ...agreements], wide: true },
    onChange: (values, form) => showField(form, "agreement", needsAgreement(statuses.get(values.status), values.affiliation))
  };
}

function fileTabs(row, { can, statuses, roles, charges, agreements, actions }) {
  const canControl = can("watchtower.control");
  const agreement = agreementField(row, statuses, agreements);
  const valued = charges.forMethod().filter(({ field }) => field);
  const keys = VALUE_FIELDS.filter((name) => valued.some(({ value_key: key }) => key === name));
  return [
    formTab("sanction", "Sanction", "Record sanction", {
      note: "For a sanction not recorded with its trace. A fine entered here is deposited in the same way as one recorded with a trace (SOP D.5.2).",
      fields: [
        { name: "sanction", label: "Sanction", type: "select", options: charges.options() },
        ...keys.map((name) => valued.find(({ value_key: key }) => key === name).field),
        noteField("Reason", { rows: 2, required: true })
      ],
      onChange: (values, form) => {
        const chosen = charges.get(values.sanction);
        for (const name of keys) showField(form, name, chosen?.value_key === name);
        if (chosen?.field) Object.assign(form.elements[chosen.value_key], { min: chosen.value_min, max: chosen.value_max }).closest("label").firstChild.textContent = chosen.field.label;
      },
      onSubmit: ({ text, ...values }) => {
        const problem = charges.validate({ ...values, reason: text });
        if (problem) throw new Error(problem.message);
        return actions.onAddEntry(NOTE_KINDS.SANCTION, text, { sanction: values.sanction, ...charges.read(values) });
      }
    }),
    ...(can("watchtower.investigate") && !row.serving ? [formTab("record", "Edit record", "Save record", {
      note: canControl ? "Every change is logged. Times traced may be changed only to correct a miscount (SOP C.1.3)." : "Every change is logged to this file.",
      fields: [
        { ...TARGET_FIELDS.name, value: row.name, required: true },
        { ...TARGET_FIELDS.affiliation, value: row.affiliation },
        { ...TARGET_FIELDS.role, value: row.role ?? MEMBER_ROLE, options: roles },
        { ...TARGET_FIELDS.status, value: row.status, options: statuses.options(row.status), required: true },
        noteField("Basis for the new status", { name: "reason", rows: 2, required: true }),
        ...(agreement.field ? [agreement.field] : []),
        ...(canControl ? [{ name: "traces", label: "Times traced", type: "number", min: 0, max: 9999, step: 1, value: String(row.traces), required: true }] : [])
      ],
      onChange: (values, form) => {
        showField(form, "reason", values.status !== row.status);
        agreement.onChange?.(values, form);
      },
      onSubmit: actions.onUpdateTarget
    })] : []),
    ...(canControl ? [formTab("merge", "Merge", "Merge files", {
      note: "The traces and notes of the duplicate file are moved into this one, and the duplicate is deleted. This file keeps its name and status. Every case that named the duplicate names this target instead.",
      fields: [{ ...TARGET_FIELDS.name, name: "duplicate", label: "Duplicate target", required: true }],
      onSubmit: ({ duplicate }) => actions.onMerge(duplicate)
    })] : [])
  ];
}

export const targetForms = (row, context) => {
  const { can, text, images, codes, grounds, actions } = context;
  return can("watchtower.note") ? [noteTab(codes, actions, text), ...(row.openCases.length || row.serving ? [] : [referTab(row, grounds, actions, text)]), imageTab(images, actions.onAddImage, { after: actions.onImagesChanged }), ...fileTabs(row, context)] : [];
};

export const statusTags = (row, { statuses, wanted }) => [...(wanted ? [{ label: `MOST WANTED · ${wanted.label}`, tone: "danger" }] : []), { label: row.status, tone: statuses.toneOf(row.status) ?? "neutral" }];
