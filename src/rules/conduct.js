import { choices } from "./format.js";

const PROCEEDING = choices([["report", "Report"], ["officer", "Lead", "warning"], ["notice", "Notice", "warning"], ["answer", "Answer"], ["decision", "Decision", "warning"], ["reconsideration", "Reconsideration"], ["final", "Final", "case"]]);
const STAGES = {
  TRIAGE: { label: "Awaiting acceptance", next: "Accept or decline the referral", tone: "warning" },
  ASSIGN: { step: "officer", label: "Awaiting a lead", next: "Take or assign the case", tone: "warning" },
  INQUIRY: { label: "Under inquiry", next: "Continue the case or close it", tone: "neutral" },
  NOTICE: { step: "notice", label: "Awaiting notice", next: "Tell the agent in writing", tone: "warning" },
  ANSWER: { step: "answer", label: "Awaiting the agent’s answer", next: "Agent may answer", by: "Answer due", tone: "neutral" },
  DECIDE: { step: "decision", label: "Answer received", next: "Read the answer and decide", by: "Decision due", tone: "warning" },
  SILENT: { step: "decision", label: "No answer within 72 hours", next: "Decide on the evidence on file", by: "Decision due", tone: "warning" },
  TELL: { step: "decision", label: "Decision not released", next: "Release the decision to the agent", tone: "warning" },
  WINDOW: { step: "reconsideration", label: "Decision released", next: "Agent may ask for reconsideration", by: "Final", tone: "neutral" },
  RECONSIDER: { step: "reconsideration", label: "Reconsideration requested", next: "Decide the reconsideration", by: "Decision due", tone: "warning" },
  FINAL: { step: "final", label: "Decision final", next: "No reconsideration requested within 72 hours", tone: "case" },
  DECIDED: { step: "final", label: "Decision final", next: "Reconsideration decided", tone: "case" },
  CLOSE: { label: "Ready to close", next: "Close the case", reason: "Nothing remains to be decided", tone: "warning" },
  CLOSED: { label: "Closed without a decision", tone: "neutral" }
};
const OWN = {
  ANSWER: { title: "Notice of allegation", state: "Awaiting your answer", by: "Answer due", reads: "notice", summons: true, tone: "warning" },
  SILENT: { title: "Notice of allegation", state: "No answer filed within 72 hours", by: "Decision due", reads: "notice", summons: true, tone: "danger" },
  HEARD: { title: "Notice of allegation", state: "Your answer is filed", by: "Decision due", reads: "notice", tone: "neutral" },
  WINDOW: { title: "Decision on your conduct", state: "You may ask for reconsideration", by: "Final", reads: "decision", summons: true, tone: "warning" },
  RECONSIDER: { title: "Request for reconsideration", state: "Your request is filed", by: "Decision due", reads: "decision", tone: "neutral" },
  FINAL: { title: "Decision on your conduct", state: "Final, no reconsideration requested", reads: "decision", tone: "case" },
  DECIDED: { title: "Reconsideration decided", state: "The decision is final", reads: "decision", summons: true, tone: "case" }
};
const SETTLED = ["FINAL", "CLOSED"];
const byDue = (a, b) => Number(!a.due) - Number(!b.due) || Date.parse(a.due) - Date.parse(b.due) || 0;

export const ownStep = (row) => ({ ...row, ...OWN[row.stage] });

export function stageOf({ stage, waits, answered_at: answered, reconsidered_at: reconsidered, lapsed }) {
  if (stage === "DECIDE" && !answered) return STAGES.SILENT;
  if (stage === "FINAL" && reconsidered) return STAGES.DECIDED;
  if (stage === "CLOSE" && lapsed) return { ...STAGES.CLOSE, reason: STAGES.FINAL.next };
  if (stage === "RECONSIDER" && waits === "command") return { ...STAGES.RECONSIDER, next: "Name the next uninvolved officer" };
  return STAGES[stage];
}

export function proceedingOf(agent) {
  const silent = !agent.answered_at && (agent.stage === "DECIDE" || agent.decided_at);
  const missed = { ...(silent && { answer: "No answer" }), ...(agent.stage === "FINAL" && !agent.appealed_at && { reconsideration: "Not requested" }) };
  return PROCEEDING.map((step) => ({ ...step, label: missed[step.value] ?? step.label }));
}

function stepsOf(row, concerned) {
  const active = concerned.filter(({ stage }) => !SETTLED.includes(stage)).sort(byDue);
  if (row.status === "CLOSED") return [];
  if (row.status === "REFERRED") return [{ stage: "TRIAGE", waits: "office", due: null }];
  if (!row.lead && active.every(({ stage }) => stage === "ASSIGN") && (active.length || !concerned.length)) return [{ stage: "ASSIGN", waits: "command", due: null }];
  if (concerned.length && !active.length) return [{ stage: "CLOSE", waits: "office", due: null, lapsed: concerned.some((agent) => stageOf(agent) === STAGES.FINAL) }];
  return concerned.length ? active : [{ stage: "INQUIRY", waits: "officer", due: row.due_on }];
}

export function conductOf(row) {
  const concerned = (row.concerned ?? []).map((agent) => ({ ...agent, label: [agent.rank, agent.name ?? "Former agent"].filter(Boolean).join(" ") }));
  const steps = row.node === "commission" ? stepsOf(row, concerned) : [];
  return { concerned, steps, standing: stageOf(steps[0] ?? concerned.find(({ stage }) => stage === "FINAL") ?? { stage: "CLOSED" }) };
}

export const holderOf = (item, step) => step.stage === "CLOSE" ? { id: item.lead, name: ["COMMAND Chief", item.lead_name].filter(Boolean).join(" or ") } : step.waits === "reviewer" ? { id: step.reviewer, name: step.reviewer_name } : step.waits === "agent" ? { name: step.name } : step.waits === "officer" ? { id: item.lead, name: item.lead_name } : {};
const acts = { TRIAGE: ["accept"], ASSIGN: ["assign", "take"], CLOSE: ["close"] };
const stepAwaits = (item, step, userId) => acts[step.stage] ? acts[step.stage].some((act) => item.may.includes(act)) : step.waits === "command" ? step.may.includes("reviewer") : holderOf(item, step).id === userId;
export const awaits = (item, { userId }) => item.steps.some((step) => stepAwaits(item, step, userId));
