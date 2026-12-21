import { getTodayIso, getWorldDateTimeLabel, toWorldDateInput } from "./dates.js";
import { recordCode } from "./format.js";

export const workflows = [
  ["general", "NODE workspace"], ["case", "WATCHTOWER · Case"], ["trace", "WATCHTOWER · Trace"], ["agreement", "CALLBOX · Agreement"],
  ["personnel", "COMMAND · Personnel"], ["intake", "COMMAND · Internal Affairs"], ["review", "COMMAND · Findings"], ["decision", "COMMAND · Decision"]
].map(([value, label]) => ({ value, label }));

export const destinations = { trace: "watchtower", case: "watchtower", agreement: "callbox", personnel: "command", intake: "command", review: "command", decision: "command" };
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
    if (!/^[a-z][a-z0-9_]{0,30}$/.test(field.key) || previous.has(field.key)) return `Row ${i + 1} needs a unique key. Start with a lowercase letter and use letters, digits or underscores.`;
    if (!field.label || !fieldTypes.includes(field.type)) return `Give ${field.key} a label and type.`;
    if (field.output && !field.output.includes("{value}")) return `Include {value} in the wording for ${field.label}.`;
    if (field.type === "choice" && (!choicesFor(field).length || (field.initial && !choicesFor(field).includes(field.initial)))) return `Check the choices and default for ${field.label}.`;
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
