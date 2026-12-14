import { showField } from "../../ui/forms.js";
import { getWorldDateLabel as dateLabel, getWorldDateTimePresentation } from "../../rules/dates.js";
import { clipText, titleCase } from "../../rules/format.js";
import { MEMBER_ROLE, NOTE_KINDS, SANCTION_OPTIONS, SANCTION_VALUES, TARGET_FIELDS, describeSanction, isLogNote, noteField, readSanctionValues, sanctionTotals, traceMeta, validateSanction } from "../../rules/watchtower.js";
import { caseNote, underInvestigation } from "../../rules/cases.js";

const kindLabel = (kind) => kind === NOTE_KINDS.EDIT ? "Record edit" : titleCase(kind);
const formTab = (id, label, submitLabel, block) => ({ id, label, block: { type: "form", submitLabel, ...block } });

function toTimelineNote(note) {
  return { ...note, title: kindLabel(note.kind), meta: traceMeta(note), tone: note.kind === NOTE_KINDS.SANCTION ? "warning" : isLogNote(note) ? "log" : undefined };
}

export const fileLink = (record, onOpen, kind = "target file") => record ? { onOpen: () => onOpen(record), openLabel: `Open ${kind} for ${record.name}` } : {};

const noteTab = (actions) => formTab("note", "Add note", "Add note", { fields: [noteField("Note", { required: true })], onSubmit: ({ text }) => actions.onAddEntry(NOTE_KINDS.NOTE, text, null) });

function referTab(row, grounds, actions) {
  const traces = row.traceNotes.toReversed().map((note) => ({ value: note.addedAt, label: [getWorldDateTimePresentation(note.addedAt)?.label ?? note.addedAt, clipText(note.text, 60)].join(" · ") }));
  return formTab("refer", "Refer", "Refer for investigation", {
    note: "Refers this target to INVESTIGATIONS flag holders under SOP D.2. Follow the referral under Cases.",
    fields: [
      { name: "trace", label: "Originating trace", type: "select", value: traces[0]?.value ?? "", options: [...traces, { value: "", label: "No single trace" }], wide: true },
      { name: "grounds", label: "Grounds (SOP D.2)", type: "checkboxes", options: grounds, required: true },
      noteField("Reason", { required: true })
    ],
    onSubmit: actions.onRefer
  });
}

function investigationTabs(row, { can, statuses, roles, actions }) {
  const canControl = can("watchtower.control");
  return [
    formTab("sanction", "Sanction", "Record sanction", {
      note: "For sanctions not recorded with a trace. Fines are deposited the same way as fines recorded in the Trace Recorder.",
      fields: [
        { name: "sanction", label: "Sanction", type: "select", options: SANCTION_OPTIONS },
        ...SANCTION_VALUES.map(({ field }) => field),
        noteField("Reason", { rows: 2, required: true })
      ],
      onChange: (values, form) => {
        for (const { sanction, field } of SANCTION_VALUES) showField(form, field.name, values.sanction === sanction);
      },
      onSubmit: ({ text, ...values }) => {
        const problem = validateSanction({ ...values, reason: text });
        if (problem) throw new Error(problem.message);
        return actions.onAddEntry(NOTE_KINDS.SANCTION, text, { sanction: values.sanction, ...readSanctionValues(values) });
      }
    }),
    formTab("record", "Edit record", "Save record", {
      note: `Every change is logged to this file. ${canControl ? "Change times traced only to correct a miscount." : "Only a 01-WATCHTOWER flag holder can correct times traced."}`,
      fields: [
        { ...TARGET_FIELDS.name, value: row.name, required: true },
        { ...TARGET_FIELDS.affiliation, value: row.affiliation },
        { ...TARGET_FIELDS.role, value: row.role ?? MEMBER_ROLE, options: roles },
        { ...TARGET_FIELDS.status, value: row.status, options: statuses.options(), required: true },
        ...(canControl ? [{ name: "traces", label: "Times traced", type: "number", min: 0, max: 9999, step: 1, value: String(row.traces), required: true }] : [])
      ],
      onSubmit: actions.onUpdateTarget
    }),
    ...(canControl ? [formTab("merge", "Merge", "Merge files", {
      note: "Moves a duplicate target file's traces and notes into this file, then deletes the duplicate. This file keeps its name and status, and cases naming the duplicate now name this target.",
      fields: [{ ...TARGET_FIELDS.name, name: "duplicate", label: "Duplicate target", required: true }],
      onSubmit: ({ duplicate }) => actions.onMerge(duplicate)
    })] : [])
  ];
}

const caseNotes = (row, cases, onOpenCase) => cases.map((item) => caseNote(item, onOpenCase, item.subjects.find((subject) => subject.target_id === row.id)?.involvementOf.label));

export function buildTargetFileView(row, { can, clearance, statuses, roles, grounds, cases, affiliation, actions }) {
  const { notes, openCases, traceNotes } = row;
  const investigate = can("watchtower.investigate");
  const statusTone = statuses.toneOf(row.status);
  const profile = [
    { label: "Status", value: row.status, tone: statusTone },
    { label: "Affiliation", value: affiliation || "—" },
    ...(row.role ? [{ label: "Group role", value: row.roleLabel }] : []),
    { label: "First trace", value: dateLabel(traceNotes[0]?.addedAt, "—") },
    { label: "Last trace", value: dateLabel(traceNotes.at(-1)?.addedAt, "—") }
  ];
  const tags = [{ label: row.status, tone: statusTone ?? "neutral" }, ...underInvestigation(openCases).map((label) => ({ label, tone: "case" }))];
  const stats = [
    { label: "Times traced", value: String(row.traces) },
    { label: "Notes", value: String(notes.filter((note) => note.kind === NOTE_KINDS.NOTE).length) }
  ];
  const blocks = [{ type: "facts", area: "aside", heading: "Target profile", items: profile }];
  const linked = caseNotes(row, cases, actions.onOpenCase);
  if (linked.length) blocks.push({ type: "notes", area: "aside", heading: "Cases", notes: linked });
  const tabs = can("watchtower.note") ? [noteTab(actions), ...(openCases.length ? [] : [referTab(row, grounds, actions)])] : [];

  if (investigate) {
    const sanctions = notes.filter((note) => note.kind === NOTE_KINDS.SANCTION);
    stats.push(...sanctionTotals(sanctions));
    blocks.push({
      type: "notes",
      area: "aside",
      heading: "Sanction record",
      emptyText: "No sanctions recorded.",
      notes: sanctions.map((note) => ({ ...note, title: describeSanction(note.details.sanction, note.details), tone: "warning" })).reverse()
    });
    tabs.push(...investigationTabs(row, { can, statuses, roles, actions }));
  }

  blocks.push({ type: "notes", area: "main", timeline: true, heading: "Trace log", emptyText: "No traces or notes recorded.", notes: notes.map(toTimelineNote).reverse() });
  if (tabs.length) blocks.push({ type: "tabs", id: "target-file-ops", area: "ops", heading: "Operations", tabs });

  return {
    kicker: "WATCHTOWER // TARGET FILE",
    title: row.name,
    clearance: clearance(investigate ? "watchtower.investigate" : "watchtower.view"),
    layout: "dossier",
    tags,
    stats,
    blocks
  };
}
