import { CASE_KINDS, NOTE_KINDS, isLogNote } from "../notes.js";
import { getWorldDatePresentation } from "../dates.js";

export const CASE_GROUNDS = Object.freeze([
  { value: "ATTACK", label: "Attack on NetWatch personnel or infrastructure" },
  { value: "HOSTILE", label: "HOSTILE or high-profile trace" },
  { value: "AI_THREAT", label: "Confirmed or suspected Blackwall / rogue AI threat" },
  { value: "RESTRICTED_TECH", label: "Unauthorized restricted network technology" },
  { value: "CONTINUING_THREAT", label: "Continuing threat beyond a routine trace" }
]);

export const CASE_ENTRY_TYPES = Object.freeze([
  { value: NOTE_KINDS.FINDING, label: "Finding" },
  { value: NOTE_KINDS.EVIDENCE, label: "Evidence / seizure" },
  { value: NOTE_KINDS.PURSUIT, label: "Pursuit development" },
  { value: NOTE_KINDS.NOTE, label: "General note" }
]);

export const SANCTIONS = Object.freeze({
  WARNING: { label: "Warning", minTraces: 1 },
  FINE: { label: "Fine", minTraces: 2 },
  AUDIT_CHAIR: { label: "Audit Chair", minTraces: 3 }
});
export const FINE_RANGE = Object.freeze({ min: 200, max: 100000 });

const KIND_LABELS = {
  NOTE: "Note",
  TRACE: "Trace",
  EDIT: "Record edit",
  CASE_OPENED: "Case opened",
  CASE_CLOSED: "Case closed",
  FINDING: "Finding",
  EVIDENCE: "Evidence",
  PURSUIT: "Pursuit",
  ASSOCIATE: "Associate",
  SANCTION: "Sanction"
};
const STATUS_TONES = { HOSTILE: "danger", DANGEROUS: "danger", MONITORED: "warning", CONTAINED: "case" };
const eddies = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const groundLabel = (value) => CASE_GROUNDS.find((ground) => ground.value === value)?.label ?? value;
const dateLabel = (value) => getWorldDatePresentation(value)?.label ?? value ?? "";

export function getSanctionTier(traces) {
  const count = Math.max(0, Math.trunc(Number(traces) || 0));
  return {
    count,
    tier: count >= 3 ? "Third or later" : count === 2 ? "Second" : count === 1 ? "First" : "No confirmed traces",
    allowed: Object.entries(SANCTIONS)
      .filter(([, sanction]) => count >= sanction.minTraces)
      .map(([value, sanction]) => ({ value, label: sanction.label }))
  };
}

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

export function getAssociates(notes) {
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

export function getSanctionHistory(notes) {
  const sanctions = notes.filter((note) => note.kind === NOTE_KINDS.SANCTION);
  const fines = sanctions.filter((note) => note.details.sanction === "FINE");
  return {
    sanctions,
    fineCount: fines.length,
    fineTotal: fines.reduce((total, note) => total + (Number(note.details.amount) || 0), 0)
  };
}

export function getTraceHistory(notes) {
  const traces = notes.filter((note) => note.kind === NOTE_KINDS.TRACE);
  return { firstAt: traces[0]?.addedAt ?? "", lastAt: traces.at(-1)?.addedAt ?? "" };
}

function toTimelineNote(note) {
  return {
    ...note,
    title: KIND_LABELS[note.kind] ?? note.kind,
    tone: note.kind === NOTE_KINDS.SANCTION ? "warning" : CASE_KINDS.has(note.kind) ? "case" : isLogNote(note) ? "log" : undefined
  };
}

const caseCode = (number) => `CASE-${String(number).padStart(3, "0")}`;

function describeSanction(note) {
  const label = SANCTIONS[note.details.sanction]?.label ?? "Sanction";
  return note.details.sanction === "FINE" ? `${label} · €$${eddies.format(Number(note.details.amount) || 0)}` : label;
}

export function buildCaseFileView(row, notes, { access, lists, actions }) {
  const status = String(row.status ?? "").trim();
  const statusTone = STATUS_TONES[status.toUpperCase()];
  const sanctionTier = getSanctionTier(row.traces);
  const { current } = getCaseState(notes);
  const caseOpen = Boolean(current?.open);
  const associates = getAssociates(notes);
  const sanctionHistory = getSanctionHistory(notes);
  const traceHistory = getTraceHistory(notes);
  const caseLabel = !current ? "No investigation" : `${caseCode(current.number)} ${caseOpen ? "open" : "closed"}`;

  const blocks = [
    {
      type: "facts",
      area: "aside",
      heading: "Subject profile",
      items: [
        { label: "Status", value: status || "—", tone: statusTone },
        { label: "Affiliation", value: row.affiliation || "—" },
        { label: "First trace", value: traceHistory.firstAt ? dateLabel(traceHistory.firstAt) : "—" },
        { label: "Last trace", value: traceHistory.lastAt ? dateLabel(traceHistory.lastAt) : "—" },
        { label: "Authorized sanctions", value: sanctionTier.allowed.map((sanction) => sanction.label).join(" · ") || "None" }
      ]
    },
    {
      type: "notes",
      area: "aside",
      heading: "Sanction record",
      emptyText: "No sanctions recorded.",
      notes: sanctionHistory.sanctions.map((note) => ({ ...note, title: describeSanction(note), tone: "warning" })).reverse()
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
    current
      ? {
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
      }
      : {
        type: "facts",
        area: "main",
        heading: "Investigation",
        items: [{ label: "No investigation opened", value: "Traces and notes are logged below. A Senior Agent or higher may open an investigation under SOP D.2.", wide: true }]
      },
    {
      type: "notes",
      area: "main",
      heading: "Case log",
      emptyText: "No case entries recorded.",
      notes: notes.map(toTimelineNote).reverse()
    }
  ];

  const tabs = [];
  tabs.push({
    id: "entry",
    label: "Log entry",
    block: {
      type: "form",
      submitLabel: "Add entry",
      fields: [
        {
          name: "kind",
          label: "Entry type",
          type: "select",
          value: caseOpen ? NOTE_KINDS.FINDING : NOTE_KINDS.NOTE,
          options: caseOpen ? CASE_ENTRY_TYPES : CASE_ENTRY_TYPES.filter((type) => type.value === NOTE_KINDS.NOTE)
        },
        { name: "text", label: "Entry", type: "textarea", maxLength: 1000, required: true }
      ],
      onSubmit: ({ kind, text }) => actions.onAddEntry(kind, text)
    }
  });

  if (sanctionTier.allowed.length) {
    tabs.push({
      id: "sanction",
      label: "Sanction",
      block: {
        type: "form",
        note: `${sanctionTier.tier} trace tier (SOP E.2). Sanctions given during a trace are recorded from the Trace Recorder.`,
        submitLabel: "Record sanction",
        fields: [
          { name: "sanction", label: "Sanction", type: "select", value: sanctionTier.allowed[0].value, options: sanctionTier.allowed },
          { name: "amount", label: `Fine (€$${eddies.format(FINE_RANGE.min)}–${eddies.format(FINE_RANGE.max)})`, type: "number", min: FINE_RANGE.min, max: FINE_RANGE.max },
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
      }
    });
  }

  if (caseOpen) {
    tabs.push({
      id: "associate",
      label: "Associate",
      block: {
        type: "form",
        submitLabel: "Record associate",
        fields: [
        { name: "name", label: "Associate name", maxLength: 100, list: lists.name, required: true },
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
      }
    });
  }

  if (access.canManageCase && caseOpen) {
    tabs.push({
      id: "case",
      label: "Close case",
      block: {
        type: "form",
        submitLabel: "Close case",
        fields: [{ name: "text", label: "Final disposition", type: "textarea", maxLength: 1000, required: true }],
        onSubmit: ({ text }) => actions.onAddEntry(NOTE_KINDS.CASE_CLOSED, text)
      }
    });
  } else if (access.canManageCase) {
    tabs.push({
      id: "case",
      label: "Open case",
      block: {
        type: "form",
        submitLabel: "Open case",
        fields: [
          { name: "grounds", label: "Grounds (SOP D.2)", type: "checkboxes", options: CASE_GROUNDS, required: true },
          { name: "text", label: "Originating trace and summary", type: "textarea", maxLength: 1000, required: true }
        ],
        onSubmit: ({ grounds, text }) => actions.onAddEntry(NOTE_KINDS.CASE_OPENED, text, { grounds })
      }
    });
  }

  tabs.push({
    id: "record",
    label: "Edit record",
    block: {
      type: "form",
      note: "Times traced is set only by the Trace Recorder.",
      submitLabel: "Save record",
      fields: [
        { name: "name", label: "Name", value: row.name, maxLength: 100, list: lists.name, required: true },
        { name: "affiliation", label: "Affiliation", value: row.affiliation, maxLength: 120, list: lists.affiliation },
        { name: "status", label: "Status", value: row.status, maxLength: 40, list: lists.status, required: true }
      ],
      onSubmit: actions.onUpdateRunner
    }
  });

  blocks.push({ type: "tabs", id: "case-file-ops", area: "ops", heading: "Operations", tabs });

  return {
    kicker: "WATCHTOWER // INVESTIGATIONS // CASE FILE",
    title: row.name ?? "Unknown",
    layout: "dossier",
    tags: [
      { label: status || "No status", tone: statusTone ?? "neutral" },
      { label: caseLabel, tone: caseOpen ? "case" : "neutral" }
    ],
    stats: [
      { label: "Times traced", value: String(sanctionTier.count) },
      { label: "Trace tier", value: sanctionTier.tier },
      { label: "Fines assessed", value: sanctionHistory.fineCount ? `€$${eddies.format(sanctionHistory.fineTotal)}` : "—", meta: sanctionHistory.fineCount ? `${sanctionHistory.fineCount} fine${sanctionHistory.fineCount === 1 ? "" : "s"}` : "" },
      { label: "Associates", value: String(associates.confirmed.length + associates.unverified.length), meta: `${associates.confirmed.length} confirmed` }
    ],
    blocks
  };
}
