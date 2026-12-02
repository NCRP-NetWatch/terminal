import { formatList } from "../../rules/format.js";
import { describeOrder, holderLabel, personOptions, unitLabel, withSerial } from "../../rules/armory.js";

export const assignItem = (rpc, item, userId, reason) => rpc("armory_assign", { p_item_id: item.id, p_user_id: userId, p_reason: reason, p_seen: item.holder_since });

export function openIssueForm({ section, rpc, units, people, holder = "", reason = units[0].notes }) {
  const [item] = units;
  const choice = units.length > 1;
  const action = item.assigned_to ? "Reassign" : "Issue";
  section.openChange(choice ? item.name : withSerial(item.name, item.serial), {
    submitLabel: `${action} item`,
    note: [
      choice ? `${units.length} in the depot.` : item.assigned_to ? `Currently issued to ${holderLabel(item)}.` : "Currently in the depot.",
      !choice && item.orders.length ? `${formatList(item.orders.map(describeOrder))} open on this item.` : "",
      item.notes ? `Notes: ${item.notes}` : ""
    ].filter(Boolean).join(" "),
    fields: [
      ...(choice ? [{ name: "unit", label: "Unit", type: "select", options: units.map((unit) => ({ value: unit.id, label: unitLabel(unit) })) }] : []),
      { name: "holder", label: `${action} to`, type: "select", value: holder, options: [{ value: "", label: "Choose agent" }, ...personOptions(people)], required: true }
    ],
    reason,
    run: (values) => assignItem(rpc, units.find(({ id }) => id === values.unit) ?? item, values.holder, values.reason),
    done: (values) => `${item.name} ${action === "Issue" ? "issued" : "reassigned"} to ${people.find((person) => person.user_id === values.holder)?.agent_name}.`
  });
}
