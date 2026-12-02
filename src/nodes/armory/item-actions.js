import { linkButton, readout } from "../../ui/dom.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { formatList } from "../../rules/format.js";
import { describeOrder, describeRequest, holderLabel, mayHold, rankLimitLabel, withSerial } from "../../rules/armory.js";
import { assignItem, openIssueForm } from "./issue-form.js";
import { createKnownFill, itemArgs, itemFields, placeOf } from "./item-fields.js";
import { modelUnits, openOrderForm } from "./order-form.js";

const REQUEST_NOTES = {
  ISSUE: "ARMORY flag holders review requests and choose which unit to issue.",
  REPAIR: "Describe what is wrong. ARMORY flag holders review requests and open the work order."
};

export function createItemActions({ groups, data, rpc, canManage, canRequest, getAccess, section, openOrder, openRequest, onSaved }) {
  const openChange = (item, change) => section.openChange(withSerial(item.name, item.serial), change);

  function openAdd(noun, last) {
    section.openChange(`Add ${noun}`, {
      submitLabel: `Add ${noun}`,
      note: last && `${withSerial(last.name, last.serial)} added. Enter another serial to add one more, or close.`,
      reasonLabel: null,
      focus: last && "serial",
      fields: itemFields(data, { ...(last ?? { category: section.getGroup() }), serial: "" }, groups),
      onChange: createKnownFill(data, last?.name),
      run: async (values) => onSaved(await rpc("armory_add", { p_serial: values.serial, ...itemArgs({ category: groups[0].id, ...values }) }), values.name),
      done: ({ name }) => `${name} added to ${placeOf(groups[0].id)}.`,
      after: (values) => openAdd(noun, values)
    });
  }

  function openIssue(item) {
    const people = data.assignees.filter((person) => person.user_id !== item.assigned_to && mayHold(data.ranks, person.rank, item));
    if (!people.length) return section.setStatus("No other named NCFO personnel are available to hold this item.");
    openIssueForm({ section, rpc, units: [item], people });
  }

  function openReturn(item) {
    openChange(item, {
      submitLabel: "Return item",
      note: `Return this item from ${holderLabel(item)} to the armory.`,
      run: ({ reason }) => assignItem(rpc, item, null, reason),
      done: () => `${item.name} returned to the armory.`
    });
  }

  function openEdit(item) {
    const count = modelUnits(data, item.name).length;
    openChange(item, {
      submitLabel: "Save item",
      note: "Correct the item's details. Changes are recorded in the armory log.",
      reasonLabel: null,
      fields: [...itemFields(data, item), ...(count > 1 ? [{ name: "scope", label: "Apply to", type: "select", options: [{ value: "one", label: "This item only" }, { value: "all", label: `All ${count} on record, each keeping its serial` }] }] : [])],
      run: async (values) => {
        const updated = await rpc("armory_update", { p_item_id: item.id, p_serial: values.serial, p_all: values.scope === "all", ...itemArgs(values) });
        onSaved(item.id, values.name);
        return updated;
      },
      done: ({ name, category }, updated) => `${updated > 1 ? `${updated} × ` : ""}${name} updated${groups.some((entry) => entry.id === category) ? "" : ` and moved to ${placeOf(category)}`}.`
    });
  }

  function openRemove(item) {
    openChange(item, {
      submitLabel: "Remove item",
      note: [
        item.assigned_to ? `Currently issued to ${holderLabel(item)}.` : "",
        "Remove this item from the armory record? Its history stays in the armory log.",
        ...item.orders.map((order) => order.units.length > 1 ? `${describeOrder(order)} continues without it.` : `This cancels ${describeOrder(order)} and returns its parts to stock.`)
      ].filter(Boolean).join(" "),
      run: ({ reason }) => rpc("armory_remove", { p_item_id: item.id, p_reason: reason }),
      done: () => `${item.name} removed from the armory.`
    });
  }

  function openRequestForm(item, kind) {
    openChange(item, {
      code: "REQUEST",
      submitLabel: `Request ${kind.toLowerCase()}`,
      note: REQUEST_NOTES[kind],
      run: ({ reason }) => rpc("armory_request", { p_kind: kind, p_item_id: item.id, p_reason: reason }),
      done: () => `${kind === "ISSUE" ? "Issue" : "Repair"} requested for ${item.name}.`
    });
  }

  function requestActions(item) {
    const { userId, rank } = getAccess();
    const open = { ISSUE: item.assigned_to !== userId && mayHold(data.ranks, rank, item), REPAIR: true };
    return Object.keys(open).filter((kind) => open[kind] && !item.requests.some((request) => request.kind === kind)).map((kind) => [`Request ${kind.toLowerCase()}`, () => openRequestForm(item, kind)]);
  }

  function holderWarning(item) {
    if (!item.assigned_to || (item.assignee_rank && mayHold(data.ranks, item.assignee_rank, item))) return [];
    return [{ term: "Holder", description: item.assignee_rank ? "Below the rank limit" : "No rank assigned", tone: "warning" }];
  }

  return {
    openAdd,
    readoutFor: (item) => readout([
      { term: "Since", description: getWorldDateLabel(item.holder_since, "—") },
      ...holderWarning(item),
      ...(item.minimum_rank ? [{ term: "Rank limit", description: rankLimitLabel(data.ranks, item.minimum_rank) }] : []),
      ...section.purchaseRows(item.purchase_id),
      ...item.requests.map((request) => ({ term: "Request", description: linkButton(describeRequest(request), "Open armory requests", () => openRequest(request)), tone: "warning" })),
      ...item.orders.map((order) => ({ term: "Work order", description: linkButton(describeOrder(order), `Open ${describeOrder(order)}`, () => openOrder(order)), tone: "warning" })),
      ...(item.service ? [{ term: "Last service", description: linkButton(describeOrder(item.service), `Open ${describeOrder(item.service)}`, () => openOrder(item.service)) }] : []),
      ...(canManage() ? [{ term: "History", description: linkButton("View", `History of ${withSerial(item.name, item.serial)}`, () => void section.openHistory(withSerial(item.name, item.serial), item.id)) }] : [])
    ]),
    actionsFor: (item) => canManage() ? [
      ...(item.assigned_to ? [["Return", () => openReturn(item)], ["Reassign", () => openIssue(item)]] : [["Issue", () => openIssue(item)]]),
      ["Work order", () => openOrderForm({ section, data, rpc, item })],
      ["Edit", () => openEdit(item)],
      ["Remove", () => openRemove(item)]
    ] : canRequest() ? requestActions(item) : []
  };
}
