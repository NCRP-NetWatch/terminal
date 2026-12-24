import { NONE, formatList, personOptions } from "../../rules/format.js";
import { sendEach } from "../../db.js";
import { describeOrder, holderLabel, mayHold, unitLabel, withSerial } from "../../rules/armory.js";

const assignItems = (rpc, items, userId, reason) => sendEach(rpc, "armory_assign", items.map((item) => ({ p_item_id: item.id, p_user_id: userId, p_reason: reason, p_seen: item.holder_since })));
const stillWith = (data, holder, ids) => [...new Set(ids)].map((id) => data.items.find((entry) => entry.id === id)).filter((entry) => entry && entry.assigned_to === holder);
const itemTitle = (item) => withSerial(item.name, item.serial);

const namesOf = (items) => formatList(items.map(({ name }) => name));
const stockField = (label, stock) => ({ name: "more", label, type: "rows", addLabel: "Add item", whole: true, columns: [{ name: "item", label: "Item in the depot", type: "select", searchable: true, options: [NONE, ...stock.map((other) => ({ value: other.id, label: itemTitle(other) }))] }] });
const reporting = (saved, done) => ({ done, after: saved && ((...result) => saved(done(...result))) });

export const freeFor = (data, person) => data.items.filter((item) => !item.assigned_to && mayHold(data.ranks, person.rank, item));
export const heldBy = (data, id) => data.items.filter((item) => item.assigned_to === id);

export function openReturnForm({ section, data, rpc, item, holder = item.assigned_to, saved }) {
  const held = heldBy(data, holder).filter((other) => other !== item);
  const from = holderLabel(item ?? held[0]);
  section.openChange(item ? itemTitle(item) : `Return from ${from}`, {
    submitLabel: "Return",
    note: item ? `Return this item from ${from} to the depot.` : "",
    fields: held.length ? [{ name: "also", label: item ? "Return with it" : "Items to return", type: "checkboxes", required: !item, value: item ? [] : held.map(({ id }) => id), options: held.map((other) => ({ value: other.id, label: itemTitle(other) })) }] : [],
    reason: "Returned",
    async run({ also = [], reason }) {
      const items = stillWith(data, holder, [...(item ? [item.id] : []), ...also]);
      await assignItems(rpc, items, null, reason);
      return items;
    },
    ...reporting(saved, (_, items) => `${namesOf(items)} returned to the depot.`)
  });
}

export function openAgentIssueForm({ section, data, rpc, person, saved }) {
  section.openChange(`Issue to ${person.agent_name}`, {
    submitLabel: "Issue items",
    note: "Only items in the depot that this agent has the rank to hold are listed.",
    fields: [{ ...stockField("Items", freeFor(data, person)), required: true }],
    async run({ more = [], reason }) {
      const items = stillWith(data, null, more.map((row) => row.item));
      if (!items.length) throw new Error("Choose at least one item in the depot.");
      await assignItems(rpc, items, person.user_id, reason);
      return items;
    },
    ...reporting(saved, (_, items) => `${namesOf(items)} issued to ${person.agent_name}.`)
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
      ...(stock.length ? [stockField("Issue with it", stock)] : [])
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
    done: (values, items) => `${namesOf(items)} ${action === "Issue" ? "issued" : "reassigned"} to ${people.find((person) => person.user_id === values.holder)?.agent_name}.`
  });
}
