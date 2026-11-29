import { CASE_KINDS, NOTE_KINDS, isLogNote } from "../notes.js";
import { getWorldDatePresentation } from "../dates.js";

// SOP D.2: grounds that warrant a high-priority investigation.
export const CASE_GROUNDS = Object.freeze([
  { value: "ATTACK", label: "Attack on NetWatch personnel or infrastructure" },
  { value: "HOSTILE", label: "HOSTILE or high-profile trace" },
  { value: "AI_THREAT", label: "Confirmed or suspected Blackwall / rogue AI threat" },
  { value: "RESTRICTED_TECH", label: "Unauthorized restricted network technology" },
  { value: "CONTINUING_THREAT", label: "Continuing threat beyond a routine trace" }
]);

// SOP D.2: what a case lead records.
export const CASE_ENTRY_TYPES = Object.freeze([
  { value: NOTE_KINDS.FINDING, label: "Finding" },
  { value: NOTE_KINDS.EVIDENCE, label: "Evidence / seizure" },
  { value: NOTE_KINDS.PURSUIT, label: "Pursuit development" },
  { value: NOTE_KINDS.NOTE, label: "General note" }
]);

// SOP E.2: sanctions unlock with the runner's confirmed trace count.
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

/** Case state is read from the log: the latest CASE_OPENED, closed by a later CASE_CLOSED. */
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

/** Latest entry per associate name wins, so a lead can later be confirmed. */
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

function describeCase(current) {
  if (!current) return "No investigation opened";
  return current.open
    ? `CASE ${current.number} OPEN · Lead ${current.lead || "unknown"} · since ${dateLabel(current.openedAt)}`
    : `CASE ${current.number} CLOSED ${dateLabel(current.closedAt)}`;
}

/**
 * Builds the INVESTIGATIONS case file for one runner.
 * actions: { onUpdateRunner(values), onAddEntry(kind, text, details) }
 * access: { canManageCase } — opening/closing a case is Senior Agent or higher (SOP D.2).
 */
export function buildCaseFileView(row, notes, { access, lists, actions }) {
  const status = String(row.status ?? "").trim();
  const sanctionTier = getSanctionTier(row.traces);
  const { current } = getCaseState(notes);
  const caseOpen = Boolean(current?.open);
  const associates = getAssociates(notes);
  const sanctionHistory = getSanctionHistory(notes);
  const traceHistory = getTraceHistory(notes);

  const blocks = [
    {
      type: "facts",
      heading: "Runner record",
      items: [
        { label: "Status", value: status || "—", tone: STATUS_TONES[status.toUpperCase()] },
        { label: "Affiliation", value: row.affiliation || "—" },
        { label: "Times traced", value: `${sanctionTier.count} (Trace Recorder)` },
        { label: "First / last trace", value: traceHistory.firstAt ? `${dateLabel(traceHistory.firstAt)} / ${dateLabel(traceHistory.lastAt)}` : "—" },
        { label: "Sanction tier", value: `${sanctionTier.tier}: ${sanctionTier.allowed.map((sanction) => sanction.label).join(", ") || "none"}` },
        { label: "Fines assessed", value: sanctionHistory.fineCount ? `${sanctionHistory.fineCount} · €$${eddies.format(sanctionHistory.fineTotal)}` : "None" },
        { label: "Investigation", value: describeCase(current), tone: caseOpen ? "case" : undefined }
      ]
    },
    {
      type: "form",
      heading: "Update record",
      submitLabel: "Save record",
      fields: [
        { name: "name", label: "Name", value: row.name, maxLength: 100, list: lists.name, required: true },
        { name: "affiliation", label: "Affiliation", value: row.affiliation, maxLength: 120, list: lists.affiliation },
        { name: "status", label: "Status", value: row.status, maxLength: 40, list: lists.status, required: true },
        { name: "traces", label: "Times traced", type: "display", value: `${sanctionTier.count} · set by the Trace Recorder` }
      ],
      onSubmit: actions.onUpdateRunner
    }
  ];

  if (current) {
    blocks.push({
      type: "facts",
      heading: caseOpen ? "Open investigation" : "Last investigation",
      items: [
        { label: "Case lead", value: current.lead || "Unknown" },
        { label: "Opened", value: dateLabel(current.openedAt) },
        { label: "Grounds", value: current.grounds.map(groundLabel).join("\n") || "—" },
        { label: "Opening summary", value: current.summary },
        ...(caseOpen ? [] : [{ label: "Final disposition", value: `${current.disposition}\n— ${current.closedBy}, ${dateLabel(current.closedAt)}` }])
      ]
    });
  }

  if (access.canManageCase && caseOpen) {
    blocks.push({
      type: "form",
      heading: "Close investigation",
      submitLabel: "Close case",
      fields: [{ name: "text", label: "Final disposition", type: "textarea", maxLength: 1000, required: true }],
      onSubmit: ({ text }) => actions.onAddEntry(NOTE_KINDS.CASE_CLOSED, text)
    });
  } else if (access.canManageCase) {
    blocks.push({
      type: "form",
      heading: "Open investigation",
      submitLabel: "Open case",
      fields: [
        { name: "grounds", label: "Grounds (SOP D.2)", type: "checkboxes", options: CASE_GROUNDS, required: true },
        { name: "text", label: "Originating trace and summary", type: "textarea", maxLength: 1000, required: true }
      ],
      onSubmit: ({ grounds, text }) => actions.onAddEntry(NOTE_KINDS.CASE_OPENED, text, { grounds })
    });
  } else if (!caseOpen) {
    blocks.push({ type: "facts", items: [{ label: "Investigation", value: "Only a Senior Agent or higher may open an investigation." }] });
  }

  blocks.push({
    type: "notes",
    heading: "Known associates",
    emptyText: "No associates recorded.",
    notes: [
      ...associates.confirmed.map((note) => ({ ...note, title: `${note.details.name} · CONFIRMED`, tone: "danger" })),
      ...associates.unverified.map((note) => ({ ...note, title: `${note.details.name} · UNVERIFIED LEAD`, tone: "log" }))
    ]
  });
  if (caseOpen) {
    blocks.push({
      type: "form",
      heading: "Record associate",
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
    });
  }

  if (sanctionTier.allowed.length) {
    blocks.push({
      type: "form",
      heading: "Record sanction (SOP E.2)",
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
    });
  }

  blocks.push(
    {
      type: "form",
      heading: "Add case entry",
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
    },
    {
      type: "notes",
      heading: "Case log (newest first)",
      emptyText: "No case entries recorded.",
      notes: notes.map(toTimelineNote).reverse()
    }
  );

  return {
    kicker: "INVESTIGATIONS // CASE FILE",
    title: row.name ?? "Unknown",
    blocks
  };
}
