import { showField } from "../../ui/forms.js";
import { getWorldDateLabel as dateLabel } from "../../rules/dates.js";
import { foldText, titleCase } from "../../rules/format.js";
import { CASE_KINDS, NOTE_KINDS, NOTE_MAX_LENGTH, SANCTION_OPTIONS, SANCTION_VALUES, TARGET_FIELDS, caseCode, caseCodeOf, caseState, describeSanction, getCases, isLogNote, readSanctionValues, sanctionTotals, validateSanction } from "../../rules/watchtower.js";

const CASE_GROUNDS = Object.freeze([
  { value: "ATTACK", label: "Attack on NetWatch personnel or infrastructure" },
  { value: "HOSTILE", label: "High-threat status or high-profile trace" },
  { value: "AI_THREAT", label: "Confirmed or suspected Blackwall / rogue AI threat" },
  { value: "RESTRICTED_TECH", label: "Unauthorized restricted network technology" },
  { value: "CONTINUING_THREAT", label: "Continuing threat beyond a routine trace" }
]);

const CASE_ENTRY_TYPES = Object.freeze([
  { value: NOTE_KINDS.FINDING, label: "Finding" },
  { value: NOTE_KINDS.EVIDENCE, label: "Evidence / seizure" },
  { value: NOTE_KINDS.PURSUIT, label: "Pursuit development" },
  { value: NOTE_KINDS.NOTE, label: "General note" }
]);

const NO_CASE_BLOCK = Object.freeze({
  type: "facts",
  area: "main",
  heading: "Case",
  items: [{ label: "No case opened", value: "Traces and notes are logged below. A Senior Agent or higher, or a 01-WATCHTOWER flag holder, may open a case under SOP D.2.", wide: true }]
});

const kindLabel = (kind) => kind === NOTE_KINDS.EDIT ? "Record edit" : titleCase(kind).replace("_", " ");
const formTab = (id, label, submitLabel, block) => ({ id, label, block: { type: "form", submitLabel, ...block } });
const groundLabel = (value) => CASE_GROUNDS.find((ground) => ground.value === value)?.label ?? value;
const caseOrder = (a, b) => b.open - a.open || b.number - a.number;
const caseDetails = (values) => ({ case: Number(values.case) });
const caseField = (openCases) => ({
  name: "case",
  label: "Case",
  type: "select",
  value: String(openCases.at(-1).number),
  options: openCases.map(({ number }) => ({ value: String(number), label: caseCode(number) }))
});

const isConfirmed = (note) => note.details.confirmed === true;
const involvementOf = (note) => isConfirmed(note) ? { label: "CONFIRMED", tone: "danger" } : { label: "UNVERIFIED LEAD", tone: "log" };

function getAssociates(notes) {
  const byCase = new Map();
  for (const note of notes) {
    if (note.kind === NOTE_KINDS.ASSOCIATE && note.details.name) byCase.set(`${caseCodeOf(note)}|${foldText(note.details.name)}`, note);
  }
  const associates = [...byCase.values()].sort((a, b) => isConfirmed(b) - isConfirmed(a));
  const people = (notes) => new Set(notes.map((note) => foldText(note.details.name))).size;
  return { notes: associates, people: people(associates), confirmedPeople: people(associates.filter(isConfirmed)) };
}

function toTimelineNote(note) {
  return {
    ...note,
    title: kindLabel(note.kind),
    meta: caseCodeOf(note),
    tone: note.kind === NOTE_KINDS.SANCTION ? "warning" : CASE_KINDS.has(note.kind) ? "case" : isLogNote(note) ? "log" : undefined
  };
}

const fileLink = (record, onOpen, kind = "target file") => record ? { onOpen: () => onOpen(record), openLabel: `Open ${kind} for ${record.name}` } : {};

function buildLogEntryTab(openCases, investigate, actions) {
  const caseOpen = investigate && openCases.length > 0;
  const kinds = caseOpen ? CASE_ENTRY_TYPES : CASE_ENTRY_TYPES.filter((type) => type.value === NOTE_KINDS.NOTE);
  return formTab("entry", investigate ? "Log entry" : "Add note", investigate ? "Add entry" : "Add note", {
    fields: [
      ...(investigate ? [{ name: "kind", label: "Entry type", type: "select", value: kinds[0].value, options: kinds }] : []),
      ...(caseOpen ? [caseField(openCases)] : []),
      { name: "text", label: investigate ? "Entry" : "Note", type: "textarea", maxLength: NOTE_MAX_LENGTH, required: true }
    ],
    onChange: caseOpen ? (values, form) => showField(form, "case", values.kind !== NOTE_KINDS.NOTE) : undefined,
    onSubmit: ({ kind = NOTE_KINDS.NOTE, text, ...values }) => actions.onAddEntry(kind, text, kind === NOTE_KINDS.NOTE ? null : caseDetails(values))
  });
}

function buildInvestigationTabs(row, { can, statuses, actions }) {
  const { openCases } = row;
  const canManageCase = can("watchtower.lead");
  const canControl = can("watchtower.control");
  const tabs = [formTab("sanction", "Sanction", "Record sanction", {
    note: "For sanctions not recorded with a trace. Fines are deposited the same way as fines recorded in the Trace Recorder.",
    fields: [
      { name: "sanction", label: "Sanction", type: "select", options: SANCTION_OPTIONS },
      ...SANCTION_VALUES.map(({ field }) => field),
      { name: "text", label: "Reason", type: "textarea", rows: 2, maxLength: NOTE_MAX_LENGTH, required: true }
    ],
    onChange: (values, form) => {
      for (const { sanction, field } of SANCTION_VALUES) showField(form, field.name, values.sanction === sanction);
    },
    onSubmit: ({ text, ...values }) => {
      const problem = validateSanction({ ...values, reason: text });
      if (problem) throw new Error(problem.message);
      return actions.onAddEntry(NOTE_KINDS.SANCTION, text, { sanction: values.sanction, ...readSanctionValues(values) });
    }
  })];

  if (openCases.length) {
    tabs.push(formTab("associate", "Associate", "Record associate", {
      fields: [
        caseField(openCases),
        { ...TARGET_FIELDS.name, label: "Associate name", required: true },
        {
          name: "confirmed",
          label: "Involvement",
          type: "select",
          value: "false",
          options: [{ value: "false", label: "Unverified lead" }, { value: "true", label: "Confirmed involvement" }]
        },
        { name: "text", label: "Context", type: "textarea", rows: 2, maxLength: NOTE_MAX_LENGTH }
      ],
      onSubmit: ({ name, confirmed, text, ...values }) => actions.onAddEntry(NOTE_KINDS.ASSOCIATE, text, { ...caseDetails(values), name, confirmed: confirmed === "true" })
    }));
  }

  if (canManageCase && openCases.length) {
    tabs.push(formTab("close", "Close case", "Close case", {
      fields: [caseField(openCases), { name: "text", label: "Final disposition", type: "textarea", maxLength: NOTE_MAX_LENGTH, required: true }],
      onSubmit: ({ text, ...values }) => actions.onAddEntry(NOTE_KINDS.CASE_CLOSED, text, caseDetails(values))
    }));
  }

  if (canManageCase) {
    tabs.push(formTab("open", "Open case", "Open case", {
      fields: [
        { name: "grounds", label: "Grounds (SOP D.2)", type: "checkboxes", options: CASE_GROUNDS, required: true },
        { name: "text", label: "Originating trace and summary", type: "textarea", maxLength: NOTE_MAX_LENGTH, required: true }
      ],
      onSubmit: ({ grounds, text }) => actions.onAddEntry(NOTE_KINDS.CASE_OPENED, text, { grounds })
    }));
  }

  tabs.push(
    formTab("record", "Edit record", "Save record", {
      note: `Every change is logged to this file. ${canControl ? "Change times traced only to correct a miscount." : "Only a 01-WATCHTOWER flag holder can correct times traced."}`,
      fields: [
        { ...TARGET_FIELDS.name, value: row.name, required: true },
        { ...TARGET_FIELDS.affiliation, value: row.affiliation },
        { ...TARGET_FIELDS.status, value: row.status, options: statuses.options(), required: true },
        ...(canControl ? [{ name: "traces", label: "Times traced", type: "number", min: 0, max: 9999, step: 1, value: String(row.traces), required: true }] : [])
      ],
      onSubmit: actions.onUpdateTarget
    }),
    ...(canControl ? [formTab("merge", "Merge", "Merge files", {
      note: "Moves a duplicate target file's traces, notes, and cases into this file, then deletes the duplicate. This file keeps its name and status; the duplicate's cases are renumbered after this file's, and associate entries naming the duplicate now name this target.",
      fields: [{ ...TARGET_FIELDS.name, name: "duplicate", label: "Duplicate target", required: true }],
      onSubmit: ({ duplicate }) => actions.onMerge(duplicate)
    })] : [])
  );
  return tabs;
}

function buildCaseBlock(item) {
  return {
    type: "facts",
    area: "main",
    heading: `${caseCode(item.number)} // ${item.open ? "Open" : "Closed"}`,
    tone: item.open ? "case" : undefined,
    items: [
      { label: "Case lead", value: item.lead || "Unknown" },
      { label: "Opened", value: dateLabel(item.openedAt) },
      { label: "Grounds", value: item.grounds.map(groundLabel).join("\n") || "—", wide: true },
      { label: "Opening summary", value: item.summary, wide: true },
      ...(item.open ? [] : [{ label: "Final disposition", value: `${item.disposition}\n— ${item.closedBy}, ${dateLabel(item.closedAt)}`, wide: true }])
    ]
  };
}

export function buildTargetFileView(row, { can, statuses, findTarget, linkedCases, actions }) {
  const { notes, openCases } = row;
  const investigate = can("watchtower.investigate");
  const statusTone = statuses.toneOf(row.status);
  const traces = notes.filter((note) => note.kind === NOTE_KINDS.TRACE);

  const profile = [
    { label: "Status", value: row.status, tone: statusTone },
    { label: "Affiliation", value: row.affiliation || "—" },
    { label: "First trace", value: dateLabel(traces[0]?.addedAt, "—") },
    { label: "Last trace", value: dateLabel(traces.at(-1)?.addedAt, "—") }
  ];
  const tags = [{ label: row.status, tone: statusTone ?? "neutral" }];
  const stats = [
    { label: "Times traced", value: String(row.traces) },
    { label: "Notes", value: String(notes.filter((note) => note.kind === NOTE_KINDS.NOTE).length) }
  ];
  const blocks = [{ type: "facts", area: "aside", heading: "Target profile", items: profile }];
  const tabs = [];
  if (investigate || can("watchtower.note")) tabs.push(buildLogEntryTab(openCases, investigate, actions));

  if (investigate) {
    const cases = getCases(notes);
    const associates = getAssociates(notes);
    const sanctions = notes.filter((note) => note.kind === NOTE_KINDS.SANCTION);
    const associateNote = (note) => {
      const file = findTarget(note.details.name);
      const { label, tone } = involvementOf(note);
      return { ...note, title: `${note.details.name} · ${label}`, tone, meta: caseCodeOf(note), ...fileLink(file !== row && file, actions.onOpenTarget) };
    };
    const shownCases = openCases.length ? openCases : cases.slice(-1);
    tags.push(...(shownCases.length ? shownCases.map((item) => ({ label: caseState(item), tone: item.open ? "case" : "neutral" })) : [{ label: "No case", tone: "neutral" }]));
    stats.splice(1, 1,
      ...sanctionTotals(sanctions),
      { label: "Associates", value: String(associates.people), meta: `${associates.confirmedPeople} confirmed` }
    );
    blocks.push(
      {
        type: "notes",
        area: "aside",
        heading: "Sanction record",
        emptyText: "No sanctions recorded.",
        notes: sanctions.map((note) => ({ ...note, title: describeSanction(note.details.sanction, note.details), tone: "warning" })).reverse()
      },
      {
        type: "notes",
        area: "aside",
        heading: "Known associates",
        emptyText: "No associates recorded.",
        notes: associates.notes.map(associateNote)
      },
      ...(linkedCases.length ? [{
        type: "notes",
        area: "aside",
        heading: "Named in cases",
        notes: linkedCases.map(({ record, note }) => {
          const { label, tone } = involvementOf(note);
          return { ...note, title: `${record.name} · ${caseCodeOf(note) || "Case"}`, meta: label, tone, ...fileLink(record, actions.onOpenTarget, "case file") };
        })
      }] : []),
      ...(cases.length ? [...cases].sort(caseOrder).map(buildCaseBlock) : [NO_CASE_BLOCK])
    );
    tabs.push(...buildInvestigationTabs(row, { can, statuses, actions }));
  }

  blocks.push({
    type: "notes",
    area: "main",
    heading: investigate ? "Case log" : "Trace log",
    emptyText: investigate ? "No case entries recorded." : "No traces or notes recorded.",
    notes: notes.map(toTimelineNote).reverse()
  });
  if (tabs.length) blocks.push({ type: "tabs", id: "target-file-ops", area: "ops", heading: "Operations", tabs });

  return {
    kicker: investigate ? "WATCHTOWER // INVESTIGATIONS // CASE FILE" : "WATCHTOWER // TARGET FILE",
    title: row.name,
    layout: "dossier",
    tags,
    stats,
    blocks
  };
}
