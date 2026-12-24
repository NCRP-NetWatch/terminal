import { agreementCode, isActive, reviewDue } from "./agreements.js";
import { TIP, memoCode } from "./cases.js";
import { choices, recordCode } from "./format.js";
import { paperCode } from "./paperwork.js";

const HOUR = 3_600_000;
const TIP_REFERRAL = 24 * HOUR;
const PACIFIC_DAY_END = 32 * HOUR;
const deadline = (due) => Date.parse(due) + (due.length === 10 ? PACIFIC_DAY_END : 0);

export const internalCode = (id) => recordCode("IA", id);
export const reportKey = (id) => `report-${id}`;
export const PROCEEDING = choices([["report", "Report"], ["officer", "Officer", "warning"], ["notice", "Notice", "warning"], ["answer", "Answer"], ["decision", "Decision", "warning"], ["reconsideration", "Reconsideration"], ["final", "Final", "case"]]);
const STAGES = {
  ASSIGN: { step: "officer", label: "Awaiting an officer", next: "Take or assign the case", tone: "warning" },
  INQUIRY: { label: "Under inquiry", next: "Name the agent concerned or close the case", tone: "neutral" },
  NOTICE: { step: "notice", label: "Awaiting notice", next: "Tell the agent in writing", tone: "warning" },
  ANSWER: { step: "answer", label: "Awaiting the agent’s answer", next: "Agent may answer", tone: "neutral" },
  DECIDE: { step: "decision", label: "Awaiting decision", next: "Decide on the evidence", tone: "warning" },
  TELL: { step: "decision", label: "Decision not released", next: "Release the decision to the agent", tone: "warning" },
  WINDOW: { step: "reconsideration", label: "Open to reconsideration", next: "Agent may ask for reconsideration", tone: "neutral" },
  RECONSIDER: { step: "reconsideration", label: "Under reconsideration", next: "Decide the reconsideration", tone: "warning" },
  FINAL: { step: "final", label: "Decided", tone: "case" },
  CLOSED: { label: "Closed without a decision", tone: "neutral" }
};
export const stageOf = ({ stage, waits }) => stage === "RECONSIDER" && waits === "command" ? { ...STAGES.RECONSIDER, next: "Name the next uninvolved officer" } : STAGES[stage];
const SETTLED = ["FINAL", "CLOSED"];
const isOpen = ({ stage }) => !SETTLED.includes(stage);
const byDue = (a, b) => Number(!a.due) - Number(!b.due) || Date.parse(a.due) - Date.parse(b.due) || 0;

export function prepareInternal(rows) {
  return rows.map((item) => {
    const agents = item.agents.map((agent) => ({ ...agent, label: [agent.rank, agent.name ?? "Former agent"].filter(Boolean).join(" ") }));
    const active = agents.filter(isOpen).sort(byDue);
    const whole = { waits: "officer", due: null };
    const steps = item.closed_at ? []
      : !item.officer && active.every(({ stage }) => stage === "ASSIGN") && (active.length || !agents.length) ? [{ ...whole, stage: "ASSIGN", waits: "command" }]
      : agents.length ? active : [{ ...whole, stage: "INQUIRY" }];
    const stage = steps[0]?.stage ?? (agents.some((agent) => agent.stage === "FINAL") ? "FINAL" : "CLOSED");
    return { ...item, code: internalCode(item.id), agents, steps, stage, open: steps.length > 0, due: steps[0]?.due ?? null };
  });
}

const holderOf = (item, step) => step.waits === "reviewer" ? { id: step.reviewer, name: step.reviewer_name } : step.waits === "agent" ? { name: step.name } : step.waits === "command" ? {} : { id: item.officer, name: item.officer_name };
const stepAwaits = (item, step, userId) => step.waits !== "command" ? holderOf(item, step).id === userId : step.stage === "ASSIGN" ? item.may.includes("assign") || item.may.includes("take") : step.may.includes("reviewer");
export const awaits = (item, { userId }) => item.steps.some((step) => stepAwaits(item, step, userId));
export const holds = (item, userId) => item.steps.some((step) => holderOf(item, step).id === userId);
export const internalSearch = (item) => [item.code, item.title, item.summary, item.reporter, item.officer_name, ...item.agents.flatMap((agent) => [agent.label, stageOf(agent).label]), ...item.entries.map(({ text }) => text)];

export const DOCKET_VIEWS = [
  { label: "All work", match: () => true },
  { label: "Assigned to me", match: (row, userId) => row.holder === userId },
  { label: "Unassigned", match: (row) => !row.holder && row.kind !== "NCPD" },
  ...["Internal Affairs", "External Affairs", "NCPD"].map((kind) => ({ label: kind, match: (row) => row.kind === kind }))
];

export function docketRows({ cases, reports, agreements, memos }) {
  return [
    ...reports.map((report) => ({ kind: "Internal Affairs", section: "internal", id: reportKey(report.id), code: paperCode(report.id), title: `Report on ${report.subject_name ?? "a former agent"}`, next: "Open a case or add it to one", tone: "warning", due: null, since: report.created_at })),
    ...cases.flatMap((item) => item.steps.map((step) => {
      const { id, name } = holderOf(item, step);
      return { kind: "Internal Affairs", section: "internal", id: item.id, code: item.code, title: item.title, next: [stageOf(step).next, step.label].filter(Boolean).join(" · "), tone: stageOf(step).tone, due: step.due, holder: id, name, since: item.opened_at };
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
