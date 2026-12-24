import { agreementCode, isActive, reviewDue } from "./agreements.js";
import { TIP, memoCode } from "./cases.js";
import { holderOf, stageOf } from "./conduct.js";
import { paperCode } from "./paperwork.js";

const HOUR = 3_600_000;
const TIP_REFERRAL = 24 * HOUR;
const PACIFIC_DAY_END = 32 * HOUR;
const deadline = (due) => Date.parse(due) + (due.length === 10 ? PACIFIC_DAY_END : 0);

export const CASE_READERS = ["affairs.internal", "affairs.officer"];
export const DOCKET_VIEWS = [
  { label: "All work", match: () => true },
  { label: "Assigned to me", match: (row, userId) => row.holder === userId },
  { label: "Unassigned", match: (row) => !row.holder && row.kind !== "NCPD" },
  ...["Cases", "External Affairs", "NCPD"].map((kind) => ({ label: kind, match: (row) => row.kind === kind }))
];

export function docketRows({ cases, reports, agreements, memos }) {
  return [
    ...reports.map((report) => ({ kind: "Cases", section: "cases", id: paperCode(report.id), code: paperCode(report.id), title: `Report on ${report.subject_name ?? "a former agent"}`, next: "Open a case or add it to one", tone: "warning", due: null, since: report.created_at })),
    ...cases.flatMap((item) => item.steps.map((step) => {
      const { id, name } = holderOf(item, step);
      const { next, label, reason = label, tone } = stageOf(step);
      return { kind: "Cases", section: "cases", id: item.code, code: item.code, title: item.title, next, state: [step.label, reason].filter(Boolean).join(" · "), tone, due: step.due, holder: id, name, since: item.created_at };
    })),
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
