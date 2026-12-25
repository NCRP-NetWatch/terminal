import { element } from "./dom.js";
import { REASON_NOTE } from "./forms.js";

const argsOf = ({ type, id, seen }, to, reason) => ({ p_type: type, p_id: String(id), p_to: to, p_reason: reason, p_seen: seen ?? null });
const others = (options, holder) => options.filter(({ value }) => value && value !== holder);

export const lapsed = (record, text) => record.lead_lapsed && element("small", "", text("responsibility.lapsed"));

export function handover({ options, holder, userId, label = "New lead", submitLabel = "Change lead", ...record }, { text, write }) {
  const choices = others(options, holder);
  return {
    submitLabel,
    note: text(`responsibility.${record.type}`),
    fields: [
      { name: "to", label, type: "select", searchable: true, required: true, value: choices.some(({ value }) => value === userId) ? userId : "", options: [{ value: "", label: "Choose an agent" }, ...choices] },
      REASON_NOTE
    ],
    run: ({ to, reason }) => write("responsibility_assign", argsOf(record, to, reason))
  };
}

export const openWork = (records, name, { text, send }) => ({
  submitLabel: "Reassign",
  note: text("responsibility.open"),
  fields: [
    ...records.map(({ title, options, holder }, index) => ({ name: `record-${index}`, label: title, type: "select", searchable: true, wide: true, options: [{ value: "", label: `Leave with ${name}` }, ...others(options, holder)] })),
    REASON_NOTE
  ],
  run(values) {
    const chosen = records.flatMap((record, index) => values[`record-${index}`] ? [argsOf(record, values[`record-${index}`], values.reason)] : []);
    if (!chosen.length) throw new Error("Choose who takes over at least one record.");
    return send(chosen);
  }
});
