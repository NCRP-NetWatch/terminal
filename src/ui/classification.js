import { UNCLASSIFIED, byName, isShare, listsNodes, sameMark } from "../rules/classification.js";
import { formatList } from "../rules/format.js";
import { compose, element, marking, readout } from "./dom.js";
import { showField } from "./forms.js";
import { historyNote } from "./history.js";

const RESTRICTED = "restricted";
const namesOf = (people) => formatList(people.map((person) => person.agent_name));
const described = (spec) => compose("span", "", marking(spec), ` ${spec.readers}`);
const heldBy = (mark, from, owner) => mark && owner ? { ...mark, nodes: mark.nodes.map((node) => node === from ? owner : node) } : mark;
const describeMark = ({ label, readers }) => `${label} · ${readers}`;
let source;
export const installClassification = (provider) => { source = provider; };

export const markTag = (...marks) => marking(source.getAccess().marks.of(...marks));
export const readMark = (value) => value === undefined ? undefined : JSON.parse(value);

export function classificationField(type, { owner, value } = {}) {
  const { marks } = source.getAccess();
  const record = marks.records[type];
  const start = value === undefined ? heldBy(record.default, record.node, owner) : value;
  const chosen = marks.resolve(type, start, owner);
  const offered = record.presets.map((mark) => ({ mark, full: marks.resolve(type, mark, owner) }));
  const entries = offered.some(({ full }) => sameMark(full, chosen)) ? offered : [{ mark: start, full: chosen }, ...offered];
  return {
    name: "classification", label: "Classification", type: "select", wide: true,
    value: JSON.stringify(entries.find(({ full }) => sameMark(full, chosen)).mark),
    options: entries.map(({ mark, full }) => ({ value: JSON.stringify(mark), label: describeMark(marks.of(full) ?? marks.open) }))
  };
}

export function protectedField(mark, noun) {
  return { name: RESTRICTED, label: "Classification", type: "select", wide: true, options: [{ value: "", label: `Same as the ${noun}` }, { value: RESTRICTED, label: describeMark(source.getAccess().marks.of(mark)) }] };
}
export const isProtected = (values) => values[RESTRICTED] === RESTRICTED;

function changeForm(type, record, data, save) {
  const { marks, text } = source.getAccess();
  const { optional, named, nodes } = marks.records[type];
  const held = data.classification;
  const open = new Set([...nodes, ...held?.nodes ?? []]);
  const preview = element("p", "form-note");
  const markFrom = ({ level, nodes: chosen = [], agents = [] }) => level === UNCLASSIFIED ? null : marks.resolve(type, { level, nodes: chosen, agents }, data.node);
  return {
    heading: "Change classification",
    submitLabel: "Save classification",
    note: text("classification.change"),
    fields: [
      { name: "level", label: "Level", type: "select", value: held?.level ?? UNCLASSIFIED, options: marks.levels.filter(({ key }) => key === held?.level || (key === UNCLASSIFIED ? optional : !byName(key) || named)).map(({ key, label }) => ({ value: key, label })) },
      { name: "nodes", label: "Limit to", type: "checkboxes", value: held?.nodes ?? [], options: marks.groups.filter(({ key }) => open.has(key)).map(({ key, label }) => ({ value: key, label })) },
      ...(named ? [{ name: "agents", label: "Named agents", type: "checkboxes", value: held?.agents ?? [], options: data.agents.map(({ user_id: value, agent_name: label }) => ({ value, label })) }] : []),
      { name: "reason", label: "Reason", maxLength: 300, required: true, wide: true }
    ],
    onChange(values, form) {
      const next = markFrom(values);
      const same = sameMark(held, next);
      showField(form, "nodes", listsNodes(values.level));
      if (named) showField(form, "agents", values.level !== UNCLASSIFIED);
      showField(form, "reason", !same && !isShare(held, next));
      preview.hidden = same;
      preview.replaceChildren(described(marks.of(next) ?? marks.open));
      form.querySelector(".form-submit").before(preview);
    },
    run: ({ reason, ...values }) => save({ p_record: type, p_id: record.id, p_classification: markFrom(values), p_reason: reason || null })
  };
}

async function openClassification(type, record, title, save) {
  const { dialog, rpc, getAccess } = source;
  const access = getAccess();
  const view = { kicker: "CLASSIFICATION", title };
  try {
    const data = await rpc("record_classification", { p_record: type, p_id: record.id });
    if (access !== getAccess()) return;
    const { marks } = access;
    const spec = marks.of(data.classification) ?? marks.open;
    const parent = marks.of(data.parent);
    const facts = [
      { term: "Marking", description: described(spec) },
      parent && { term: "Also limited by the record it is filed on", description: described(parent) },
      data.named.length && { term: "Named agents", description: namesOf(data.named) },
      data.classification && marks.records[type].readers && { term: "Also read by", description: compose("span", "", marks.records[type].readers, data.assigned.length > 0 && element("small", "", namesOf(data.assigned))) }
    ].filter(Boolean);
    dialog.open({ ...view, blocks: [
      { type: "content", content: readout(facts, "readout readout-stack") },
      data.can_classify && dialog.form(changeForm(type, record, data, save)),
      data.changes.length > 0 && { type: "notes", heading: "Changes", notes: data.changes.map(historyNote) }
    ] });
  } catch (error) {
    dialog.open({ ...view, blocks: [{ type: "content", content: element("p", "form-note", `Could not open the classification. ${error.message}`) }] });
  }
}

export function recordMark(type, record, title, save, parent) {
  const { marks } = source.getAccess();
  return marking(marks.of(record.classification, parent) ?? marks.open, () => void openClassification(type, record, title, save));
}
