import { getTodayIso, olderThan } from "./dates.js";
import { codedTitle, recordCode, sumOf } from "./format.js";
import { excerpt } from "./markdown.js";
import { UNSETTLED, provenanceOf } from "./watchtower.js";

export const caseCode = (id) => recordCode("CASE", id);
export const memoCode = (id) => recordCode("CBX", id);
export const CASE_STATUS = Object.freeze({ REFERRED: "REFERRED", OPEN: "OPEN", CLOSED: "CLOSED" });
export const EVIDENCE = "EVIDENCE";
export const SITREP = "SITREP";
export const TIP = "TIP";
const CASE_REVIEW = "CASE_REVIEW";
const CLOSINGS = new Set(["CLOSED", "FOLDED"]);
export const underInvestigation = (ids) => ids.map((id) => `UNDER INVESTIGATION · ${caseCode(id)}`);
export const entryCode = (no) => `#${no}`;

const TRIAGE_DAYS = 3;
const ENTRY_DAYS = 14;
const isOverdue = (dueOn) => Boolean(dueOn) && dueOn < getTodayIso();

function caseReviewers(row) {
  const reviewers = new Map();
  for (const note of row.notes.toReversed()) {
    const id = note.details?.reviewer_id;
    if (note.kind !== CASE_REVIEW || !id || reviewers.has(id)) continue;
    reviewers.set(id, { id, author: note.author, addedAt: note.addedAt, current: note.details.case_version === row.updated_at });
  }
  return [...reviewers.values()];
}

function lapseOf(row, entries) {
  if (row.status === CASE_STATUS.REFERRED && olderThan(row.created_at, TRIAGE_DAYS)) return `Awaiting triage over ${TRIAGE_DAYS} days`;
  if (row.status === CASE_STATUS.OPEN && olderThan(entries.at(-1)?.addedAt ?? row.created_at, ENTRY_DAYS)) return `No entry in ${ENTRY_DAYS} days`;
}

export function prepareCases(rows, codes) {
  return rows.map((row) => {
    const subjects = row.subjects.map((subject) => ({ ...subject, involvementOf: codes.of("involvement", subject.involvement) }));
    const subjectName = (id) => subjects.find((subject) => subject.id === Number(id))?.name;
    const numbers = new Map(row.notes.filter((note) => note.no).map((note) => [note.id, note.no]));
    const notes = row.notes.filter((note) => note.kind !== CASE_REVIEW).map((note) => {
      const entry = codes.get("case_entry", note.kind);
      const { label, tone } = entry ?? codes.of("case_log", note.kind);
      const details = note.details ?? {};
      const { reliability, meta } = provenanceOf(details, codes);
      const cites = (details.cites ?? []).map((id) => numbers.get(id)).filter(Boolean).map(entryCode);
      return {
        ...note,
        details,
        logged: !entry,
        reliability,
        unsettled: Boolean(entry) && UNSETTLED.has(details.reliability),
        title: [note.no && entryCode(note.no), label, details.item && `${details.item} ×${details.quantity ?? 1}`, reliability?.label].filter(Boolean).join(" · "),
        tone: tone ?? (entry ? undefined : "log"),
        meta: [subjectName(details.subject), ...meta, cites.length && `Based on ${cites.join(", ")}`].filter(Boolean).join(" · ")
      };
    });
    const entries = notes.filter((note) => !note.logged);
    const objectives = row.objectives.map((objective) => ({ ...objective, overdue: !objective.done && isOverdue(objective.dueOn) }));
    const purchases = row.purchases ?? [];
    const ncpd = row.team.filter((member) => member.ncpd);
    return {
      ...row,
      code: caseCode(row.id),
      statusOf: codes.of("case_status", row.status),
      subjects,
      notes,
      reviewers: caseReviewers(row),
      entries,
      history: notes.filter((note) => note.logged),
      evidence: entries.filter((note) => note.kind === EVIDENCE),
      situation: entries.findLast((note) => note.kind === SITREP),
      conclusion: row.status === CASE_STATUS.CLOSED ? notes.findLast((note) => CLOSINGS.has(note.kind)) : null,
      unsettled: entries.filter((note) => note.unsettled).length,
      agents: row.team.filter((member) => !member.ncpd),
      ncpd,
      joint: ncpd.length > 0,
      objectives,
      done: objectives.filter((objective) => objective.done).length,
      lapse: lapseOf(row, entries),
      overdue: isOverdue(row.due_on) && row.status !== CASE_STATUS.CLOSED,
      purchases,
      spent: sumOf(purchases, ({ spent }) => Number(spent)),
      held: sumOf(purchases, ({ held }) => Number(held))
    };
  });
}

export const caseNote = (item, onOpen, involvement) => ({
  title: codedTitle(item),
  text: excerpt(item.summary, 160),
  meta: [item.statusOf.label, involvement, item.lead_name && `Lead: ${item.lead_name}`].filter(Boolean).join(" · "),
  tone: item.statusOf.tone,
  onOpen: () => onOpen(item.id),
  openLabel: `Open ${item.code}`
});
export const names = (item, { targetIds = [], groupId } = {}) => item.subjects.some((subject) => targetIds.includes(subject.target_id) || (groupId && subject.group_id === groupId));
export const caseSearchFields = (item) => [item.code, item.title, item.summary, item.lead_name, item.statusOf.label, ...item.team.map(({ agent_name: name }) => name), ...item.subjects.map(({ name }) => name), ...item.notes.flatMap(({ text, details }) => [text, details.source])];
export const imagesOf = (items) => items.flatMap((item) => item.notes.map((note) => note.details.image).filter(Boolean));
