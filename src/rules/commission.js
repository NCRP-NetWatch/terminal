import { agreementCode, isActive, reviewDue } from "./agreements.js";
import { TIP, memoCode } from "./cases.js";
import { choices, recordCode } from "./format.js";

const HOUR = 3_600_000;
const TIP_REFERRAL = 24 * HOUR;
const PACIFIC_DAY_END = 32 * HOUR;
const deadline = (due) => Date.parse(due) + (due.length === 10 ? PACIFIC_DAY_END : 0);

export const matterCode = (id) => recordCode("IA", id);
export const PROCEEDING = choices([["report", "Report"], ["officer", "Officer", "warning"], ["notice", "Notice", "warning"], ["answer", "Answer"], ["decision", "Decision", "warning"], ["reconsideration", "Reconsideration"], ["final", "Final", "case"]]);
const STAGES = {
  ASSIGN: { step: "officer", label: "Awaiting an officer", next: "Take or assign the matter", tone: "warning" },
  NOTICE: { step: "notice", label: "Awaiting notice", next: "Tell the agent in writing", tone: "warning" },
  ANSWER: { step: "answer", label: "Awaiting the agent’s answer", next: "Agent may answer", tone: "neutral" },
  DECIDE: { step: "decision", label: "Awaiting decision", next: "Decide the matter", tone: "warning" },
  TELL: { step: "decision", label: "Decision not released", next: "Release the decision to the agent", tone: "warning" },
  WINDOW: { step: "reconsideration", label: "Open to reconsideration", next: "Agent may ask for reconsideration", tone: "neutral" },
  RECONSIDER: { step: "reconsideration", label: "Under reconsideration", next: "Decide the reconsideration", tone: "warning" },
  FINAL: { step: "final", label: "Decided", tone: "case" },
  CLOSED: { label: "Closed without a decision", tone: "neutral" }
};
export const stageOf = ({ stage, waits }) => stage === "RECONSIDER" && waits === "command" ? { ...STAGES.RECONSIDER, next: "Assign the next uninvolved officer" } : STAGES[stage];
export const isOpen = ({ stage }) => stage !== "FINAL" && stage !== "CLOSED";
export const seatOf = (matter) => matter.appealed_at ? { id: matter.reviewer, name: matter.reviewer_name } : { id: matter.officer, name: matter.officer_name };
export const awaits = (matter, { userId }) => matter.waits === "command" ? matter.may.includes("assign") || matter.may.includes("take") : ["officer", "reviewer"].includes(matter.waits) && matter[matter.waits] === userId;

export const DOCKET_VIEWS = [
  { label: "All work", match: () => true },
  { label: "Assigned to me", match: (row, userId) => row.holder === userId },
  { label: "Unassigned", match: (row) => !row.holder && row.kind !== "NCPD" },
  ...["Internal Affairs", "External Affairs", "NCPD"].map((kind) => ({ label: kind, match: (row) => row.kind === kind }))
];

export function docketRows({ matters, agreements, memos }) {
  return [
    ...matters.filter(isOpen).map((matter) => {
      const seat = seatOf(matter);
      return { kind: "Internal Affairs", section: "internal", id: matter.id, code: matterCode(matter.id), title: matter.subject_name, next: stageOf(matter).next, tone: stageOf(matter).tone,
        due: matter.due, holder: matter.waits === "agent" ? undefined : seat.id, name: matter.waits === "agent" ? matter.subject_name : seat.name, since: matter.reported_at };
    }),
    ...agreements.filter((row) => reviewDue(row) || (!row.lead && isActive(row))).map((row) => ({
      kind: "External Affairs", section: "external", id: row.id, code: agreementCode(row.id), title: `${row.party} · ${row.title}`, next: reviewDue(row) ? "Review the agreement" : "Assign a liaison", tone: "warning",
      due: reviewDue(row) ? row.review_on : null, holder: row.lead, name: row.lead_name, since: row.created_at })),
    ...memos.map((memo) => ({
      kind: "NCPD", section: "memoranda", id: memo.id, code: memoCode(memo.id), title: memo.subject, next: memo.kind === TIP ? "Refer or answer the tip" : "Answer the memorandum", tone: "warning",
      due: memo.kind === TIP ? new Date(Date.parse(memo.created_at) + TIP_REFERRAL).toISOString() : null, name: undefined, since: memo.created_at }))
  ].sort((a, b) => Number(!a.due) - Number(!b.due) || (a.due ? deadline(a.due) - deadline(b.due) : 0) || Date.parse(a.since) - Date.parse(b.since));
}

const URGENCY = ["Overdue", "Due within 24 hours", "Due later", "No deadline"];
export function docketGroups(rows, now = Date.now()) {
  const urgencyOf = ({ due }) => !due ? 3 : deadline(due) < now ? 0 : deadline(due) < now + 24 * HOUR ? 1 : 2;
  return URGENCY.map((label, index) => ({ label, rows: rows.filter((row) => urgencyOf(row) === index) }));
}
