import { getWorldDateLabel as dateLabel } from "../../rules/dates.js";
import { foldText, formatEddies, plural } from "../../rules/format.js";
import { CASE_KINDS, FINE_LABEL, FINE_RANGE, NOTE_KINDS, NOTE_MAX_LENGTH, RUNNER_FIELDS, SANCTION_OPTIONS, caseCode, caseCodeOf, describeSanction, getCases, isLogNote, validateSanction } from "../../rules/watchtower.js";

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
  items: [{ label: "No case opened", value: "Traces and notes are logged below. A Senior Agent or higher may open a case under SOP D.2.", wide: true }]
});

const kindLabel = (kind) => kind === NOTE_KINDS.EDIT ? "Record edit" : kind[0] + kind.slice(1).toLowerCase().replace("_", " ");
const formTab = (id, label, submitLabel, block) => ({ id, label, block: { type: "form", submitLabel, ...block } });
const groundLabel = (value) => CASE_GROUNDS.find((ground) => ground.value === value)?.label ?? value;
const caseState = (item) => `${caseCode(item.number)} ${item.open ? "open" : "closed"}`;
const caseOrder = (a, b) => b.open - a.open || b.number - a.number;
const caseDetails = (values) => ({ case: Number(values.case) });
const caseField = (openCases) => ({
  name: "case",
  label: "Case",
  type: "select",
  value: String(openCases.at(-1).number),
  options: openCases.map(({ number }) => ({ value: String(number), label: caseCode(number) }))
});

function getAssociates(notes) {
  const byCase = new Map();
  for (const note of notes) {
    if (note.kind === NOTE_KINDS.ASSOCIATE && note.details.name) byCase.set(`${caseCodeOf(note)}|${foldText(note.details.name)}`, note);
  }
  const associates = [...byCase.values()];
  const confirmed = associates.filter((note) => note.details.confirmed === true);
  const people = (notes) => new Set(notes.map((note) => foldText(note.details.name))).size;
  return {
    confirmed,
    unverified: associates.filter((note) => note.details.confirmed !== true),
    people: people(associates),
    confirmedPeople: people(confirmed)
  };
}

function getSanctionHistory(notes) {
  const sanctions = notes.filter((note) => note.kind === NOTE_KINDS.SANCTION);
  const fines = sanctions.filter((note) => note.details.sanction === "FINE");
  return {
    sanctions,
    fineCount: fines.length,
    fineTotal: fines.reduce((total, note) => total + (Number(note.details.amount) || 0), 0)
  };
}

function getTraceHistory(notes) {
  const traces = notes.filter((note) => note.kind === NOTE_KINDS.TRACE);
  return { firstAt: traces[0]?.addedAt ?? "", lastAt: traces.at(-1)?.addedAt ?? "" };
}

function toTimelineNote(note) {
  return {
    ...note,
    title: kindLabel(note.kind),
    meta: note.kind === NOTE_KINDS.SANCTION ? undefined : caseCodeOf(note),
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
    onChange: caseOpen ? (values, form) => { form.elements.case.closest("label").hidden = values.kind === NOTE_KINDS.NOTE; } : undefined,
    onSubmit: ({ kind = NOTE_KINDS.NOTE, text, ...values }) => actions.onAddEntry(kind, text, kind === NOTE_KINDS.NOTE ? null : caseDetails(values))
  });
}

function buildInvestigationTabs(row, { openCases, canManageCase, statuses, lists, actions }) {
  const tabs = [formTab("sanction", "Sanction", "Record sanction", {
    note: "For sanctions not recorded with a trace. Fines are deposited the same way as fines recorded in the Trace Recorder.",
    fields: [
      { name: "sanction", label: "Sanction", type: "select", options: SANCTION_OPTIONS },
      { name: "amount", label: FINE_LABEL, type: "number", min: FINE_RANGE.min, max: FINE_RANGE.max },
      { name: "text", label: "Reason", type: "textarea", rows: 2, maxLength: 800, required: true }
    ],
    onChange: (values, form) => {
      form.elements.amount.closest("label").hidden = values.sanction !== "FINE";
    },
    onSubmit: ({ sanction, amount, text }) => {
      const problem = validateSanction({ sanction, amount, reason: text });
      if (problem) throw new Error(problem.message);
      return actions.onAddEntry(NOTE_KINDS.SANCTION, text, sanction === "FINE" ? { sanction, amount: Number(amount) } : { sanction });
    }
  })];

  if (openCases.length) {
    tabs.push(formTab("associate", "Associate", "Record associate", {
      fields: [
        caseField(openCases),
        { ...RUNNER_FIELDS.name, label: "Associate name", list: lists.name, required: true },
        {
          name: "confirmed",
          label: "Involvement",
          type: "select",
          value: "false",
          options: [{ value: "false", label: "Unverified lead" }, { value: "true", label: "Confirmed involvement" }]
        },
        { name: "text", label: "Context", type: "textarea", rows: 2, maxLength: 800 }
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
      note: "Times traced is set only by the Trace Recorder.",
      fields: [
        { ...RUNNER_FIELDS.name, value: row.name, list: lists.name, required: true },
        { ...RUNNER_FIELDS.affiliation, value: row.affiliation, list: lists.affiliation },
        { ...RUNNER_FIELDS.status, value: row.status, options: statuses.options(), required: true }
      ],
      onSubmit: actions.onUpdateRunner
    }),
    formTab("merge", "Merge", "Merge files", {
      note: "Moves a duplicate target file's traces, notes, and cases into this file, then deletes the duplicate. This file keeps its name and status; the duplicate's cases are renumbered after this file's, and associate entries naming the duplicate now name this target.",
      fields: [{ ...RUNNER_FIELDS.name, name: "duplicate", label: "Duplicate target", list: lists.name, required: true }],
      onSubmit: ({ duplicate }) => actions.onMerge(duplicate)
    })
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

export function buildRunnerFileView(row, notes, { investigate, canAddNote, canManageCase, statuses, lists, findTarget, linkedCases = [], actions }) {
  const status = String(row.status ?? "").trim();
  const statusTone = statuses.toneOf(status) || undefined;
  const cases = getCases(notes);
  const openCases = cases.filter((item) => item.open);
  const traceHistory = getTraceHistory(notes);
  const logNotes = investigate ? notes : notes.filter((note) => !CASE_KINDS.has(note.kind));

  const profile = [
    { label: "Status", value: status || "—", tone: statusTone },
    { label: "Affiliation", value: row.affiliation || "—" },
    { label: "First trace", value: traceHistory.firstAt ? dateLabel(traceHistory.firstAt) : "—" },
    { label: "Last trace", value: traceHistory.lastAt ? dateLabel(traceHistory.lastAt) : "—" }
  ];
  const tags = [{ label: status || "No status", tone: statusTone ?? "neutral" }];
  const stats = [
    { label: "Times traced", value: String(row.traces ?? 0) },
    { label: "Notes", value: String(logNotes.filter((note) => note.kind === NOTE_KINDS.NOTE).length) }
  ];
  const blocks = [{ type: "facts", area: "aside", heading: "Target profile", items: profile }];
  const tabs = [];
  if (investigate || canAddNote) tabs.push(buildLogEntryTab(openCases, investigate, actions));

  if (investigate) {
    const associates = getAssociates(notes);
    const sanctionHistory = getSanctionHistory(notes);
    const associateNote = (note, label, tone) => {
      const file = findTarget(note.details.name);
      return { ...note, title: `${note.details.name} · ${label}`, tone, meta: caseCodeOf(note), ...fileLink(file !== row && file, actions.onOpenTarget) };
    };
    const shownCases = openCases.length ? openCases : cases.slice(-1);
    tags.push(...(shownCases.length ? shownCases.map((item) => ({ label: caseState(item), tone: item.open ? "case" : "neutral" })) : [{ label: "No case", tone: "neutral" }]));
    stats.splice(1, 1,
      { label: "Fines assessed", value: sanctionHistory.fineCount ? formatEddies(sanctionHistory.fineTotal) : "—", meta: sanctionHistory.fineCount ? plural(sanctionHistory.fineCount, "fine") : "" },
      { label: "Associates", value: String(associates.people), meta: `${associates.confirmedPeople} confirmed` }
    );
    blocks.push(
      {
        type: "notes",
        area: "aside",
        heading: "Sanction record",
        emptyText: "No sanctions recorded.",
        notes: sanctionHistory.sanctions.map((note) => ({ ...note, title: describeSanction(note.details.sanction, note.details.amount), tone: "warning" })).reverse()
      },
      {
        type: "notes",
        area: "aside",
        heading: "Known associates",
        emptyText: "No associates recorded.",
        notes: [
          ...associates.confirmed.map((note) => associateNote(note, "CONFIRMED", "danger")),
          ...associates.unverified.map((note) => associateNote(note, "UNVERIFIED LEAD", "log"))
        ]
      },
      ...(linkedCases.length ? [{
        type: "notes",
        area: "aside",
        heading: "Named in cases",
        notes: linkedCases.map(({ record, note }) => ({
          ...note,
          title: `${record.name} · ${caseCodeOf(note) || "Case"}`,
          meta: note.details.confirmed === true ? "CONFIRMED" : "UNVERIFIED LEAD",
          tone: note.details.confirmed === true ? "danger" : "log",
          ...fileLink(record, actions.onOpenTarget, "case file")
        }))
      }] : []),
      ...(cases.length ? [...cases].sort(caseOrder).map(buildCaseBlock) : [NO_CASE_BLOCK])
    );
    tabs.push(...buildInvestigationTabs(row, { openCases, canManageCase, statuses, lists, actions }));
  }

  blocks.push({
    type: "notes",
    area: "main",
    heading: investigate ? "Case log" : "Trace log",
    emptyText: investigate ? "No case entries recorded." : "No traces or notes recorded.",
    notes: logNotes.map(toTimelineNote).reverse()
  });
  if (tabs.length) blocks.push({ type: "tabs", id: "runner-file-ops", area: "ops", heading: "Operations", tabs });

  return {
    kicker: investigate ? "WATCHTOWER // INVESTIGATIONS // CASE FILE" : "WATCHTOWER // TARGET FILE",
    title: row.name ?? "Unknown",
    layout: "dossier",
    tags,
    stats,
    blocks
  };
}
