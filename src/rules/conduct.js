import { choices } from "./format.js";

export const PROCEEDING = choices([["report", "Report"], ["officer", "Lead", "warning"], ["notice", "Notice", "warning"], ["answer", "Answer"], ["decision", "Decision", "warning"], ["reconsideration", "Reconsideration"], ["final", "Final", "case"]]);
const STAGES = {
  TRIAGE: { label: "Awaiting acceptance", next: "Accept or decline the referral", tone: "warning" },
  ASSIGN: { step: "officer", label: "Awaiting a lead", next: "Take or assign the case", tone: "warning" },
  INQUIRY: { label: "Under inquiry", next: "Continue the case or close it", tone: "neutral" },
  NOTICE: { step: "notice", label: "Awaiting notice", next: "Tell the agent in writing", tone: "warning" },
  ANSWER: { step: "answer", label: "Awaiting the agent’s answer", next: "Agent may answer", tone: "neutral" },
  DECIDE: { step: "decision", label: "Awaiting decision", next: "Decide on the evidence", tone: "warning" },
  TELL: { step: "decision", label: "Decision not released", next: "Release the decision to the agent", tone: "warning" },
  WINDOW: { step: "reconsideration", label: "Open to reconsideration", next: "Agent may ask for reconsideration", tone: "neutral" },
  RECONSIDER: { step: "reconsideration", label: "Under reconsideration", next: "Decide the reconsideration", tone: "warning" },
  FINAL: { step: "final", label: "Decided", tone: "case" },
  CLOSED: { label: "Closed without a decision", tone: "neutral" }
};
const SETTLED = ["FINAL", "CLOSED"];
const byDue = (a, b) => Number(!a.due) - Number(!b.due) || Date.parse(a.due) - Date.parse(b.due) || 0;

export const stageOf = ({ stage, waits }) => stage === "RECONSIDER" && waits === "command" ? { ...STAGES.RECONSIDER, next: "Name the next uninvolved officer" } : STAGES[stage];

function stepsOf(row, concerned) {
  const active = concerned.filter(({ stage }) => !SETTLED.includes(stage)).sort(byDue);
  if (row.status === "CLOSED") return [];
  if (row.status === "REFERRED") return [{ stage: "TRIAGE", waits: "office", due: null }];
  if (!row.lead && active.every(({ stage }) => stage === "ASSIGN") && (active.length || !concerned.length)) return [{ stage: "ASSIGN", waits: "command", due: null }];
  return concerned.length ? active : [{ stage: "INQUIRY", waits: "officer", due: row.due_on }];
}

export function conductOf(row) {
  const concerned = (row.concerned ?? []).map((agent) => ({ ...agent, label: [agent.rank, agent.name ?? "Former agent"].filter(Boolean).join(" ") }));
  const steps = row.node === "commission" ? stepsOf(row, concerned) : [];
  return { concerned, steps, stage: steps[0]?.stage ?? (concerned.some(({ stage }) => stage === "FINAL") ? "FINAL" : "CLOSED") };
}

export const holderOf = (item, step) => step.waits === "reviewer" ? { id: step.reviewer, name: step.reviewer_name } : step.waits === "agent" ? { name: step.name } : step.waits === "officer" ? { id: item.lead, name: item.lead_name } : {};
const acts = { TRIAGE: ["accept"], ASSIGN: ["assign", "take"] };
const stepAwaits = (item, step, userId) => acts[step.stage] ? acts[step.stage].some((act) => item.may.includes(act)) : step.waits === "command" ? step.may.includes("reviewer") : holderOf(item, step).id === userId;
export const awaits = (item, { userId }) => item.steps.some((step) => stepAwaits(item, step, userId));
