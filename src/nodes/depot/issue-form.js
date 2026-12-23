import { NONE, formatList, personOptions } from "../../rules/format.js";
import { sendEach } from "../../db.js";
import { describeOrder, holderLabel, mayHold, unitLabel, withSerial } from "../../rules/armory.js";

const assignItems = (rpc, items, userId, reason) => sendEach(rpc, "armory_assign", items.map((item) => ({ p_item_id: item.id, p_user_id: userId, p_reason: reason, p_seen: item.holder_since })));
const stillWith = (data, holder, ids) => [...new Set(ids)].map((id) => data.items.find((entry) => entry.id === id)).filter((entry) => entry && entry.assigned_to === holder);
const itemTitle = (item) => withSerial(item.name, item.serial);

export function openReturnForm({ section, data, rpc, item }) {
  const held = data.items.filter((other) => other !== item && other.assigned_to === item.assigned_to);
  section.openChange(itemTitle(item), {
    submitLabel: "Return",
    note: `Return this item from ${holderLabel(item)} to the depot.`,
    fields: held.length ? [{ name: "also", label: "Return with it", type: "checkboxes", options: held.map((other) => ({ value: other.id, label: itemTitle(other) })) }] : [],
    reason: "Returned",
    async run({ also = [], reason }) {
      const items = stillWith(data, item.assigned_to, [item.id, ...also]);
      await assignItems(rpc, items, null, reason);
      return items;
    },
    done: (_, items) => `${formatList(items.map(({ name }) => name))} returned to the depot.`
  });
}

export function openIssueForm({ section, data, rpc, units, people, holder = "", reason }) {
  const [item] = units;
  const choice = units.length > 1;
  const action = item.assigned_to ? "Reassign" : "Issue";
  const stock = item.assigned_to ? [] : data.items.filter((other) => !other.assigned_to && !units.includes(other));
  section.openChange(choice ? item.name : itemTitle(item), {
    submitLabel: `${action} item`,
    note: [
      choice ? `${units.length} in the depot.` : item.assigned_to ? `Currently issued to ${holderLabel(item)}.` : "Currently in the depot.",
      !choice && item.orders.length ? `${formatList(item.orders.map(describeOrder))} open on this item.` : "",
      item.notes ? `Notes: ${item.notes}` : ""
    ].filter(Boolean).join(" "),
    fields: [
      ...(choice ? [{ name: "unit", label: "Unit", type: "select", options: units.map((unit) => ({ value: unit.id, label: unitLabel(unit) })) }] : []),
      { name: "holder", label: `${action} to`, type: "select", value: holder, options: [{ value: "", label: "Choose agent" }, ...personOptions(people)], required: true },
      ...(stock.length ? [{ name: "more", label: "Issue with it", type: "rows", addLabel: "Add item", whole: true, columns: [{ name: "item", label: "Item in the depot", type: "select", searchable: true, options: [NONE, ...stock.map((other) => ({ value: other.id, label: itemTitle(other) }))] }] }] : [])
    ],
    reason,
    async run({ unit, holder: agent, more = [], reason: why }) {
      const items = stillWith(data, item.assigned_to, [unit ?? item.id, ...more.map((row) => row.item)]);
      const { agent_name: name, rank } = people.find((person) => person.user_id === agent);
      const barred = items.filter((entry) => !mayHold(data.ranks, rank, entry));
      if (barred.length) throw new Error(`${name} does not have the rank for ${formatList(barred.map(itemTitle))}.`);
      await assignItems(rpc, items, agent, why);
      return items;
    },
    done: (values, items) => `${formatList(items.map(({ name }) => name))} ${action === "Issue" ? "issued" : "reassigned"} to ${people.find((person) => person.user_id === values.holder)?.agent_name}.`
  });
}
