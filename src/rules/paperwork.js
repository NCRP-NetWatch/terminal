import { getTodayIso, getWorldDateTimeLabel, toWorldDateInput } from "./dates.js";
import { recordCode } from "./format.js";

export const workflows = [
  { value: "general", label: "NODE workspace", workspace: true },
  { value: "case", label: "Case", node: "watchtower", link: "case_id" },
  { value: "trace", label: "Trace", node: "watchtower", link: "target_id" },
  { value: "agreement", label: "Agreement", node: "commission", link: "agreement_id" },
  { value: "personnel", label: "Personnel", node: "command", link: "subject", releasable: true },
  { value: "service", label: "Agent submission", node: "command", link: "subject" },
  { value: "training", label: "Training", node: "academy", link: "subject", workspace: true, releasable: true },
  { value: "intake", label: "Allegation", node: "commission", internal: true },
  { value: "notice", label: "Notice of allegation", node: "commission", link: "parent_id", internal: true, shared: true },
  { value: "answer", label: "Answer", node: "commission", link: "parent_id", internal: true, response: true },
  { value: "review", label: "Findings", node: "commission", link: "parent_id", internal: true },
  { value: "decision", label: "Decision", node: "commission", link: "parent_id", internal: true, releasable: true },
  { value: "appeal", label: "Request for reconsideration", node: "commission", link: "parent_id", internal: true, response: true }
].map((flow) => ({ ...flow, name: flow.label, label: flow.node ? flow.node.toUpperCase() + " · " + flow.label : flow.label }));
export const workflowOf = (key) => workflows.find((flow) => flow.value === key);
export const paperDecisions = [{ value: "ACCEPTED", label: "Accepted", action: "Accept", tone: "case" }, { value: "DECLINED", label: "Declined", action: "Decline", tone: "warning" }];
export function paperStanding(row) {
  if (row.workflow === "service") return paperDecisions.find(({ value }) => value === row.decision) ?? { label: "Awaiting review", tone: "warning" };
  if (row.can_release) return row.shared_at ? { label: "Released to the agent", tone: "case" } : { label: "Not released", tone: "neutral" };
  return null;
}
export const fieldTypes = ["text", "narrative", "date", "choice"];
export const answersFor = (fields, values) => {
  const answers = {};
  for (const field of fields) {
    const [key, match] = field.when?.split("=") ?? [];
    if (key && answers[key] !== match) continue;
    answers[field.key] = (values["answer_" + field.key] ?? "").trim();
  }
  return answers;
};

export const paperCode = (id) => recordCode("FILE", id);
export const initialAnswer = (field) => field.type === "date" && field.initial === "today" ? toWorldDateInput(getTodayIso()) : field.initial || "";
export const choicesFor = (field) => (field.choices || "").split("|").map((value) => value.trim()).filter(Boolean);

export function validateTemplate(fields) {
  if (!fields.length || fields.length > 20) return "Use 1 to 20 fields.";
  const previous = new Map();
  for (const [i, field] of fields.entries()) {
    if (!/^[a-z][a-z0-9_]{0,30}$/.test(field.key) || previous.has(field.key)) return `Row ${i + 1} needs a unique key. Start with a lowercase letter and use letters, digits, or underscores.`;
    if (!field.label || !fieldTypes.includes(field.type)) return `Give ${field.key} a label and type.`;
    if (field.output && !field.output.includes("{value}")) return `Include {value} in the wording for ${field.label}.`;
    if (field.type === "choice") {
      const options = choicesFor(field);
      if (!options.length || new Set(options).size !== options.length || (field.initial && !options.includes(field.initial))) return `Check the choices and default for ${field.label}.`;
    }
    if (field.type === "date" && field.initial && field.initial !== "today") {
      const date = new Date(field.initial);
      if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== field.initial) return `Use today or YYYY-MM-DD for ${field.label}.`;
    }
    if (field.when) {
      const [key, match, extra] = field.when.split("=");
      const source = previous.get(key);
      if (extra !== undefined || source?.type !== "choice" || !choicesFor(source).includes(match)) return `Show ${field.label} when an earlier choice matches, for example outcome=Other.`;
    }
    previous.set(field.key, field);
  }
  if (!fields.some((field) => field.required === "yes" && !field.when)) return "Require at least one field that always appears.";
}

export function paperText({ template, answers, author, context, created_at, trace_at, id, marking }) {
  const lines = [marking, `# ${template.title}`, [context, trace_at && "Trace · " + getWorldDateTimeLabel(trace_at), id && paperCode(id)].filter(Boolean).join(" · "),
    [author.rank, author.name, author.node?.toUpperCase(), author.subnode?.toUpperCase(), getWorldDateTimeLabel(created_at)].filter(Boolean).join(" · ")];
  for (const field of template.fields) {
    if (!Object.hasOwn(answers, field.key)) continue;
    const value = answers[field.key];
    if (!value) continue;
    const output = field.output || `## ${field.label}\n\n{value}`;
    lines.push(output.replaceAll("{value}", () => value));
  }
  return lines.filter(Boolean).join("\n\n");
}
