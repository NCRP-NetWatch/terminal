import { linkButton, readout } from "../../ui/dom.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { describeOrder, describeRequest, holderLabel, mayHold, modelUnits, rankLimitLabel, withSerial } from "../../rules/armory.js";
import { assignItem, openIssueForm } from "./issue-form.js";
import { createKnownFill, itemArgs, itemFields, orderLink, placeOf } from "./item-fields.js";
import { openOrderForm } from "./order-form.js";

const REQUEST_NOTES = {
  ISSUE: "DEPOT flag holders review requests and choose which unit to issue.",
  REPAIR: "Describe what is wrong. DEPOT flag holders review requests and open the work order."
};

export function createItemActions({ groups, data, rpc, canManage, canRequest, getAccess, section, openOrder, openRequest, onSaved }) {
  const openChange = (item, change) => section.openChange(withSerial(item.name, item.serial), change);

  function openAdd(noun, last) {
    section.openChange(`Add ${noun}`, {
      submitLabel: `Add ${noun}`,
      note: noun === "daemon" ? "For recovered Blackwall evidence, check the possession exception first. Record an identifier, WATCHTOWER reference, condition, sender, recipient, time, purpose and receipt (SOP G.5)." : last && `${withSerial(last.name, last.serial)} added. Enter another serial to add one more, or close.`,
      reasonLabel: null,
      focus: last && "serial",
      fields: itemFields(data, { ...(last ?? { category: section.getGroup() }), serial: "" }, groups),
      onChange: createKnownFill(data, last?.name),
      run: async (values) => onSaved(await rpc("armory_add", { p_serial: values.serial, ...itemArgs(data, { category: groups[0].id, ...values }) }), values.name),
      done: ({ name }) => `${name} added to ${placeOf(groups[0].id)}.`,
      after: (values) => openAdd(noun, values)
    });
  }

  function openIssue(item) {
    const people = data.assignees.filter((person) => person.user_id !== item.assigned_to && mayHold(data.ranks, person.rank, item));
    if (!people.length) return section.setStatus("No other NCFO personnel can hold this item.");
    openIssueForm({ section, rpc, units: [item], people });
  }

  function openReturn(item) {
    openChange(item, {
      submitLabel: "Return item",
      note: `Return this item from ${holderLabel(item)} to the depot.`,
      reason: "Returned",
      run: ({ reason }) => assignItem(rpc, item, null, reason),
      done: () => `${item.name} returned to the depot.`
    });
  }

  function openEdit(item) {
    const count = modelUnits(data.items, item.name).length;
    openChange(item, {
      submitLabel: "Save item",
      note: item.duty_weapon ? "Duty weapons are available to all agents. Unmark the model before setting a rank limit." :
        count > 1 && data.control ? "Rank limits apply to the whole model. Choose all units to change the limit. This also applies your other edits to all units except their serials." : "Correct the item's details. Changes are recorded in the depot log.",
      reasonLabel: null,
      fields: [...itemFields(data, item), ...(count > 1 ? [{ name: "scope", label: "Apply to", type: "select", options: [{ value: "one", label: "This item only" }, { value: "all", label: `All ${count} on record, each keeping its serial` }] }] : [])],
      run: async (values) => {
        const updated = await rpc("armory_update", { p_item_id: item.id, p_serial: values.serial, p_all: values.scope === "all", ...itemArgs(data, values, item) });
        onSaved(item.id, values.name);
        return updated;
      },
      done: ({ name, category }, updated) => `${updated > 1 ? `${updated} × ` : ""}${name} updated${groups.some((entry) => entry.id === category) ? "" : ` and moved to ${placeOf(category)}`}.`
    });
  }

  function openRemove(item) {
    openChange(item, {
      submitLabel: item.category === "DAEMON" && data.codex.entry("daemon", item.name)?.origin === "FORGED" ? "Record disposal" : "Remove item",
      note: [
        item.assigned_to ? `Currently issued to ${holderLabel(item)}.` : "",
        item.category === "DAEMON" && data.codex.entry("daemon", item.name)?.origin === "FORGED"
          ? "Verify written WATCHTOWER release and that no hold or possession exception remains. Record the disposal authority, date and custodian (SOP G.5.4.3)."
          : "Remove this item from the record? Its history stays in the depot log.",
        ...item.orders.map((order) => order.units.length > 1 ? `${describeOrder(order)} continues without it.` : `This cancels ${describeOrder(order)} and returns its parts to stock.`)
      ].filter(Boolean).join(" "),
      run: ({ reason }) => rpc("armory_remove", { p_item_id: item.id, p_reason: reason }),
      done: () => `${item.name} removed from the record.`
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
    const kinds = item.assigned_to !== userId && mayHold(data.ranks, rank, item) ? ["ISSUE", "REPAIR"] : ["REPAIR"];
    return kinds.filter((kind) => !item.requests.some((request) => request.kind === kind)).map((kind) => [`Request ${kind.toLowerCase()}`, () => openRequestForm(item, kind)]);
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
      ...item.requests.map((request) => ({ term: "Request", description: linkButton(describeRequest(request), "Open depot requests", () => openRequest(request)), tone: "warning" })),
      ...item.orders.map((order) => ({ term: "Work order", description: orderLink(order, openOrder), tone: "warning" })),
      ...(item.service ? [{ term: "Last service", description: orderLink(item.service, openOrder) }] : []),
      ...(canManage() ? [{ term: "History", description: linkButton("View", `History of ${withSerial(item.name, item.serial)}`, () => void section.openHistory(withSerial(item.name, item.serial), item.id)) }] : [])
    ]),
    actionsFor: (item) => item.category === "DAEMON" && data.codex.entry("daemon", item.name)?.origin === "FORGED"
      ? (data.control ? [["Record disposal", () => openRemove(item)]] : [])
      : canManage() ? [
      ...(item.assigned_to ? [["Return", () => openReturn(item)], ["Reassign", () => openIssue(item)]] : [["Issue", () => openIssue(item)]]),
      ["Work order", () => openOrderForm({ section, data, rpc, item })],
      ["Edit", () => openEdit(item)],
      ...(data.control ? [["Remove", () => openRemove(item)]] : [])
    ] : canRequest() ? requestActions(item) : []
  };
}
