import { showField } from "../../ui/forms.js";
import { getWorldDateLabel as dateLabel, getWorldStampPresentation } from "../../rules/dates.js";
import { titleCase } from "../../rules/format.js";
import { excerpt } from "../../rules/markdown.js";
import { MEMBER_ROLE, NOTE_KINDS, TARGET_FIELDS, VALUE_FIELDS, entryField, isLogNote, needsAgreement, noteField, traceBody, traceMeta, traceText } from "../../rules/watchtower.js";
import { caseNote, underInvestigation } from "../../rules/cases.js";

const kindLabel = (kind) => kind === NOTE_KINDS.EDIT ? "Record edit" : titleCase(kind);
const formTab = (id, label, submitLabel, block) => ({ id, label, block: { type: "form", submitLabel, ...block } });

function traceLog(notes, charges) {
  const sanctionAt = new Map(notes.filter((note) => note.kind === NOTE_KINDS.SANCTION).map((note) => [note.addedAt, note]));
  const paired = new Set(notes.filter((note) => note.kind === NOTE_KINDS.TRACE).map((note) => sanctionAt.get(note.addedAt)).filter(Boolean));
  return notes.filter((note) => !paired.has(note)).map((note) => {
    const trace = note.kind === NOTE_KINDS.TRACE;
    const sanction = trace ? sanctionAt.get(note.addedAt) : note.kind === NOTE_KINDS.SANCTION && note;
    const charged = sanction && charges.describe(sanction.details.sanction, sanction.details);
    return { ...note, ...(trace && { text: traceBody(note) }), title: trace ? ["Trace", charged].filter(Boolean).join(" · ") : charged || kindLabel(note.kind), meta: traceMeta(note), tone: sanction ? "warning" : isLogNote(note) ? "log" : undefined };
  });
}

export const fileLink = (record, onOpen, kind = "target file") => record ? { onOpen: () => onOpen(record), openLabel: `Open ${kind} for ${record.name}` } : {};

const imageTab = (images, actions) => formTab("image", "Add image", "Upload image", {
  fields: [
    { name: "purpose", label: "Use as", type: "select", options: [{ value: "attachment", label: "Attachment" }, { value: "portrait", label: "File photo (replaces the current one)" }] },
    { name: "caption", label: "Caption", maxLength: 200, wide: true },
    images.field("Image", { required: true })
  ],
  onSubmit: actions.onAddImage
});

const noteTab = (actions) => formTab("note", "Add note", "Add note", { fields: [entryField("Note", { required: true })], onSubmit: ({ text }) => actions.onAddEntry(NOTE_KINDS.NOTE, text, null) });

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
      note: "For sanctions not recorded with a trace. Fines are deposited the same way as fines recorded with a trace.",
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
    ...(can("watchtower.investigate") ? [formTab("record", "Edit record", "Save record", {
      note: canControl ? "Every change is logged. Change times traced only to correct a miscount." : "Every change is logged to this file.",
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
      note: "Moves a duplicate target file's traces and notes into this file, then deletes the duplicate. This file keeps its name and status, and cases naming the duplicate now name this target.",
      fields: [{ ...TARGET_FIELDS.name, name: "duplicate", label: "Duplicate target", required: true }],
      onSubmit: ({ duplicate }) => actions.onMerge(duplicate)
    })] : [])
  ];
}

const caseNotes = (row, cases, onOpenCase) => cases.map((item) => caseNote(item, onOpenCase, item.subjects.find((subject) => subject.target_id === row.id)?.involvementOf.label));

export function buildTargetFileView(row, { can, clearance, text, images, statuses, roles, grounds, charges, wanted, cases, affiliation, extraBlocks = [], agreements = [], actions }) {
  const { notes, openCases, traceNotes } = row;
  const statusTone = statuses.toneOf(row.status);
  const profile = [
    { label: "Status", value: row.status, tone: statusTone },
    { label: "Rules of engagement", value: statuses.get(row.status)?.description, tone: statusTone, wide: true },
    ...(needsAgreement(statuses.get(row.status), row.affiliation) && !row.agreement_id ? [{ label: "Protective agreement", value: "None in force. Link an approved agreement or change the status.", tone: "warning", wide: true }] : []),
    { label: "Affiliation", value: affiliation || "—" },
    ...(row.role ? [{ label: "Group role", value: row.roleLabel }] : []),
    { label: "First trace", value: dateLabel(traceNotes[0]?.addedAt, "—") },
    { label: "Last trace", value: dateLabel(row.lastTrace?.addedAt, "—") }
  ];
  const tags = [...(wanted ? [{ label: `MOST WANTED · ${wanted.label}`, tone: "danger" }] : []), { label: row.status, tone: statusTone ?? "neutral" }, ...underInvestigation(openCases).map((label) => ({ label, tone: "case" }))];
  const stats = [
    { label: "Times traced", value: String(row.traces) },
    { label: "Notes", value: String(notes.filter((note) => note.kind === NOTE_KINDS.NOTE).length) }
  ];
  const attachments = images.of("target", row.id, "attachment");
  const blocks = [
    { type: "content", area: "aside", content: images.frame(images.portraitOf("target", row.id), { size: "portrait", label: `File photo of ${row.name}`, onRemove: actions.onRemoveImage }) },
    { type: "facts", area: "aside", heading: "Target profile", items: profile },
    ...(attachments.length ? [{ type: "content", area: "aside", heading: "Images", content: images.gallery(attachments, { label: row.name, onRemove: actions.onRemoveImage }) }] : [])
  ];
  const linked = caseNotes(row, cases, actions.onOpenCase);
  if (linked.length) blocks.push({ type: "notes", area: "aside", heading: "Cases", notes: linked });
  blocks.push(...extraBlocks.map((block) => ({ area: "aside", ...block })));
  const tabs = can("watchtower.note") ? [noteTab(actions), ...(openCases.length ? [] : [referTab(row, grounds, actions, text)]), imageTab(images, actions), ...fileTabs(row, { can, statuses, roles, charges, agreements, actions })] : [];
  const sanctions = notes.filter((note) => note.kind === NOTE_KINDS.SANCTION);
  stats.push(...charges.totals(sanctions));
  blocks.push({
    type: "notes",
    area: "aside",
    heading: "Sanction record",
    emptyText: "No sanctions recorded.",
    notes: sanctions.map((note) => ({ ...note, title: charges.describe(note.details.sanction, note.details), tone: "warning" })).reverse()
  });
  blocks.push({ type: "notes", area: "main", timeline: true, heading: "Trace log", emptyText: "No traces or notes recorded.", notes: traceLog(notes, charges).reverse() });
  if (tabs.length) blocks.push({ type: "tabs", id: "target-file-ops", area: "ops", heading: "Operations", tabs });

  return {
    kicker: "WATCHTOWER // TARGET FILE",
    title: row.name,
    clearance: clearance("watchtower.view"),
    layout: "dossier",
    tags,
    stats,
    blocks
  };
}
