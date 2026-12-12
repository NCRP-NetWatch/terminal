import { getTodayIso } from "./dates.js";
import { clipText, recordCode, sumOf } from "./format.js";

export const caseCode = (id) => recordCode("CASE", id);
export const memoCode = (id) => recordCode("CBX", id);
export const CASE_STATUS = Object.freeze({ REFERRED: "REFERRED", OPEN: "OPEN", CLOSED: "CLOSED" });
export const EVIDENCE = "EVIDENCE";
export const RELEASABLE = new Set(["FINDING", "PURSUIT", "NOTE"]);
export const TIP = "TIP";
export const underInvestigation = (ids) => ids.map((id) => `UNDER INVESTIGATION · ${caseCode(id)}`);

const isOverdue = (dueOn) => Boolean(dueOn) && dueOn < getTodayIso();

export function prepareCases(rows, codes) {
  const entryOf = (kind) => codes.get("case_entry", kind) ?? codes.get("case_log", kind) ?? { label: kind };
  return rows.map((row) => {
    const subjects = row.subjects.map((subject) => ({ ...subject, involvementOf: codes.get("involvement", subject.involvement) ?? { label: subject.involvement } }));
    const subjectName = (id) => subjects.find((subject) => subject.id === Number(id))?.name;
    const notes = row.notes.map((note) => {
      const { label, tone } = entryOf(note.kind);
      const details = note.details ?? {};
      return { ...note, details, title: details.item ? `${label} · ${details.item} ×${details.quantity ?? 1}` : label, tone: tone ?? (codes.get("case_log", note.kind) ? "log" : undefined), meta: subjectName(details.subject) ?? "", released: row.released_entries.includes(note.id) };
    });
    const objectives = row.objectives.map((objective) => ({ ...objective, overdue: !objective.done && isOverdue(objective.dueOn) }));
    const spent = sumOf(row.purchases, ({ spent }) => Number(spent));
    const held = sumOf(row.purchases, ({ held }) => Number(held));
    return {
      ...row,
      code: caseCode(row.id),
      statusOf: codes.get("case_status", row.status) ?? { label: row.status },
      subjects,
      notes,
      evidence: notes.filter((note) => note.kind === EVIDENCE),
      objectives,
      done: objectives.filter((objective) => objective.done).length,
      overdue: isOverdue(row.due_on) && row.status !== CASE_STATUS.CLOSED,
      spent,
      held
    };
  });
}

export const caseNote = (item, onOpen, involvement) => ({
  title: `${item.code} · ${item.title}`,
  text: clipText(item.summary, 160),
  meta: [item.statusOf.label, involvement, item.lead_name && `Lead: ${item.lead_name}`].filter(Boolean).join(" · "),
  tone: item.statusOf.tone,
  onOpen: () => onOpen(item.id),
  openLabel: `Open ${item.code}`
});
export const names = (item, { targetIds = [], groupId } = {}) => item.subjects.some((subject) => targetIds.includes(subject.target_id) || (groupId && subject.group_id === groupId));
export const caseSearchFields = (item) => [item.code, item.title, item.summary, item.lead_name, item.statusOf.label, ...item.subjects.map(({ name }) => name), ...item.notes.map(({ text }) => text)];
export const imagesOf = (items) => items.flatMap((item) => item.notes.map((note) => note.details.image).filter(Boolean));
