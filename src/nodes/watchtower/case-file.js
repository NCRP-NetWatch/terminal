import { getWorldDatePresentation } from "../../rules/dates.js";
import { formatEddies, plural } from "../../rules/format.js";
import { CASE_KINDS, FINE_RANGE, NOTE_KINDS, NOTE_MAX_LENGTH, RUNNER_FIELDS, describeSanction, getSanctionTier, isLogNote } from "../../rules/watchtower.js";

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

const kindLabel = (kind) => kind === NOTE_KINDS.EDIT ? "Record edit" : kind[0] + kind.slice(1).toLowerCase().replace("_", " ");
const formTab = (id, label, submitLabel, block) => ({ id, label, block: { type: "form", submitLabel, ...block } });
const groundLabel = (value) => CASE_GROUNDS.find((ground) => ground.value === value)?.label ?? value;
const dateLabel = (value) => getWorldDatePresentation(value)?.label ?? value ?? "";

export function getCaseState(notes) {
  let current = null;
  let caseCount = 0;
  for (const note of notes) {
    if (note.kind === NOTE_KINDS.CASE_OPENED) {
      caseCount += 1;
      current = {
        open: true,
        number: caseCount,
        openedAt: note.addedAt,
        lead: note.author,
        grounds: Array.isArray(note.details.grounds) ? note.details.grounds : [],
        summary: note.text
      };
    } else if (note.kind === NOTE_KINDS.CASE_CLOSED && current?.open) {
      current = { ...current, open: false, closedAt: note.addedAt, closedBy: note.author, disposition: note.text };
    }
  }
  return { current, caseCount };
}

function getAssociates(notes) {
  const byName = new Map();
  for (const note of notes) {
    if (note.kind !== NOTE_KINDS.ASSOCIATE || !note.details.name) continue;
    byName.set(String(note.details.name).trim().toLocaleLowerCase(), note);
  }
  const associates = [...byName.values()];
  return {
    confirmed: associates.filter((note) => note.details.confirmed === true),
    unverified: associates.filter((note) => note.details.confirmed !== true)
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
    tone: note.kind === NOTE_KINDS.SANCTION ? "warning" : CASE_KINDS.has(note.kind) ? "case" : isLogNote(note) ? "log" : undefined
  };
}

const caseCode = (number) => `CASE-${String(number).padStart(3, "0")}`;

function buildLogEntryTab(caseOpen, investigate, actions) {
  const kinds = investigate && caseOpen ? CASE_ENTRY_TYPES : CASE_ENTRY_TYPES.filter((type) => type.value === NOTE_KINDS.NOTE);
  return formTab("entry", investigate ? "Log entry" : "Add note", investigate ? "Add entry" : "Add note", {
    fields: [
      ...(investigate ? [{ name: "kind", label: "Entry type", type: "select", value: kinds[0].value, options: kinds }] : []),
      { name: "text", label: investigate ? "Entry" : "Note", type: "textarea", maxLength: NOTE_MAX_LENGTH, required: true }
    ],
    onSubmit: ({ kind, text }) => actions.onAddEntry(kind ?? NOTE_KINDS.NOTE, text)
  });
}

function buildInvestigationTabs(row, { caseOpen, sanctionTier, canManageCase, statuses, lists, actions }) {
  const tabs = [];
  if (sanctionTier.allowed.length) {
    tabs.push(formTab("sanction", "Sanction", "Record sanction", {
      note: `${sanctionTier.tier} trace tier (SOP E.2). Sanctions given during a trace are recorded from the Trace Recorder.`,
      fields: [
        { name: "sanction", label: "Sanction", type: "select", value: sanctionTier.allowed[0].value, options: sanctionTier.allowed },
        { name: "amount", label: `Fine (${formatEddies(FINE_RANGE.min)}–${formatEddies(FINE_RANGE.max)})`, type: "number", min: FINE_RANGE.min, max: FINE_RANGE.max },
        { name: "text", label: "Reason", type: "textarea", rows: 2, maxLength: 800 }
      ],
      onChange: (values, form) => {
        form.elements.amount.closest("label").hidden = values.sanction !== "FINE";
      },
      onSubmit: ({ sanction, amount, text }) => actions.onAddEntry(
        NOTE_KINDS.SANCTION,
        text,
        sanction === "FINE" ? { sanction, amount: Number(amount) } : { sanction }
      )
    }));
  }

  if (caseOpen) {
    tabs.push(formTab("associate", "Associate", "Record associate", {
      fields: [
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
      onSubmit: ({ name, confirmed, text }) => actions.onAddEntry(NOTE_KINDS.ASSOCIATE, text, { name, confirmed: confirmed === "true" })
    }));
  }

  if (canManageCase && caseOpen) {
    tabs.push(formTab("case", "Close case", "Close case", {
      fields: [{ name: "text", label: "Final disposition", type: "textarea", maxLength: NOTE_MAX_LENGTH, required: true }],
      onSubmit: ({ text }) => actions.onAddEntry(NOTE_KINDS.CASE_CLOSED, text)
    }));
  } else if (canManageCase) {
    tabs.push(formTab("case", "Open case", "Open case", {
      fields: [
        { name: "grounds", label: "Grounds (SOP D.2)", type: "checkboxes", options: CASE_GROUNDS, required: true },
        { name: "text", label: "Originating trace and summary", type: "textarea", maxLength: NOTE_MAX_LENGTH, required: true }
      ],
      onSubmit: ({ grounds, text }) => actions.onAddEntry(NOTE_KINDS.CASE_OPENED, text, { grounds })
    }));
  }

  tabs.push(formTab("record", "Edit record", "Save record", {
    note: "Times traced is set only by the Trace Recorder.",
    fields: [
      { ...RUNNER_FIELDS.name, value: row.name, list: lists.name, required: true },
      { ...RUNNER_FIELDS.affiliation, value: row.affiliation, list: lists.affiliation },
      { ...RUNNER_FIELDS.status, value: row.status, options: statuses.options(), required: true }
    ],
    onSubmit: actions.onUpdateRunner
  }));
  return tabs;
}

function buildCaseBlock(current, caseOpen) {
  if (!current) {
    return {
      type: "facts",
      area: "main",
      heading: "Investigation",
      items: [{ label: "No investigation opened", value: "Traces and notes are logged below. A Senior Agent or higher may open an investigation under SOP D.2.", wide: true }]
    };
  }
  return {
    type: "facts",
    area: "main",
    heading: `${caseCode(current.number)} // ${caseOpen ? "Open investigation" : "Last investigation"}`,
    tone: caseOpen ? "case" : undefined,
    items: [
      { label: "Case lead", value: current.lead || "Unknown" },
      { label: "Opened", value: dateLabel(current.openedAt) },
      { label: "Grounds", value: current.grounds.map(groundLabel).join("\n") || "—", wide: true },
      { label: "Opening summary", value: current.summary, wide: true },
      ...(caseOpen ? [] : [{ label: "Final disposition", value: `${current.disposition}\n— ${current.closedBy}, ${dateLabel(current.closedAt)}`, wide: true }])
    ]
  };
}

export function buildRunnerFileView(row, notes, { investigate, canAddNote, canManageCase, statuses, lists, actions }) {
  const status = String(row.status ?? "").trim();
  const statusTone = statuses.toneOf(status) || undefined;
  const sanctionTier = getSanctionTier(row.traces);
  const { current } = getCaseState(notes);
  const caseOpen = Boolean(current?.open);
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
    { label: "Times traced", value: String(sanctionTier.count) },
    { label: "Notes", value: String(logNotes.filter((note) => note.kind === NOTE_KINDS.NOTE).length) }
  ];
  const blocks = [{ type: "facts", area: "aside", heading: "Subject profile", items: profile }];
  const tabs = [];
  if (investigate || canAddNote) tabs.push(buildLogEntryTab(caseOpen, investigate, actions));

  if (investigate) {
    const associates = getAssociates(notes);
    const sanctionHistory = getSanctionHistory(notes);
    profile.push({ label: "Authorized sanctions", value: sanctionTier.allowed.map((sanction) => sanction.label).join(" · ") || "None" });
    tags.push({ label: !current ? "No investigation" : `${caseCode(current.number)} ${caseOpen ? "open" : "closed"}`, tone: caseOpen ? "case" : "neutral" });
    stats.splice(1, 1,
      { label: "Trace tier", value: sanctionTier.tier },
      { label: "Fines assessed", value: sanctionHistory.fineCount ? formatEddies(sanctionHistory.fineTotal) : "—", meta: sanctionHistory.fineCount ? plural(sanctionHistory.fineCount, "fine") : "" },
      { label: "Associates", value: String(associates.confirmed.length + associates.unverified.length), meta: `${associates.confirmed.length} confirmed` }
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
          ...associates.confirmed.map((note) => ({ ...note, title: `${note.details.name} · CONFIRMED`, tone: "danger" })),
          ...associates.unverified.map((note) => ({ ...note, title: `${note.details.name} · UNVERIFIED LEAD`, tone: "log" }))
        ]
      },
      buildCaseBlock(current, caseOpen)
    );
    tabs.push(...buildInvestigationTabs(row, { caseOpen, sanctionTier, canManageCase, statuses, lists, actions }));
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
    kicker: investigate ? "WATCHTOWER // INVESTIGATIONS // CASE FILE" : "WATCHTOWER // NETRUNNER FILE",
    title: row.name ?? "Unknown",
    layout: "dossier",
    tags,
    stats,
    blocks
  };
}
