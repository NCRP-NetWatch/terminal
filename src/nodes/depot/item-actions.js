import { linkButton, readout } from "../../ui/dom.js";
import { sendEach } from "../../db.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { describeOrder, describeRequest, holderLabel, mayHold, modelUnits, rankLimitLabel, withCount, withSerial } from "../../rules/armory.js";
import { assignItem, openIssueForm } from "./issue-form.js";
import { createKnownFill, itemArgs, itemFields, orderLink, placeOf, serialsField, serialsOf } from "./item-fields.js";
import { openOrderForm } from "./order-form.js";

export function createItemActions({ groups, data, rpc, text, canManage, canTrace, canRequest, getAccess, section, openOrder, openRequest, onSaved }) {
  const openChange = (item, change) => section.openChange(withSerial(item.name, item.serial), change);

  function openAdd(noun, last) {
    section.openChange(`Add ${noun}s`, {
      submitLabel: `Add ${noun}s`,
      note: [last && `${last.message} Add more, or close.`, "One unit is added for each serial. With no serial, one unit is added without one."].filter(Boolean).join(" "),
      reasonLabel: null,
      focus: last && "name",
      fields: itemFields(data, { ...(last?.values ?? { category: section.getGroup() }), serial: "" }, groups).map((field) => field.name === "serial" ? serialsField(field, "one unit each") : field),
      onChange: createKnownFill(data, last?.values.name),
      async run(values, form) {
        const serials = serialsOf(values.serial);
        const args = itemArgs(data, { category: groups[0].id, ...values });
        let id;
        await sendEach(rpc, "armory_add", (serials.length ? serials : [""]).map((serial) => ({ p_serial: serial, ...args })), (added, { p_serial: serial }) => {
          id = added;
          form.elements.serial.value = serialsOf(form.elements.serial.value).filter((entry) => entry !== serial).join("\n");
        });
        onSaved(id, values.name);
        return serials.length || 1;
      },
      done: ({ name }, count) => addedTo(name, count),
      after: (values) => openAdd(noun, { values, message: addedTo(values.name, Math.max(1, serialsOf(values.serial).length)) })
    });
  }
  const addedTo = (name, count) => `${withCount(name, count)} added to ${placeOf(groups[0].id)}.`;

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
      note: [
        data.control && item.category === "WEAPON" ? "A rank limit of None makes this a duty weapon, which an agent of any rank may request (SOP G.1.2)." : "",
        count > 1 && data.control ? "A change to the rank limit must be applied to all units. Each keeps its serial." : "Changes are recorded in the depot log."
      ].filter(Boolean).join(" "),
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
      submitLabel: "Remove item",
      note: [
        item.assigned_to ? `Currently issued to ${holderLabel(item)}.` : "",
        "Remove this item from the record? Its history is kept in the depot log.",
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
      note: text(`depot.requests.${kind.toLowerCase()}`),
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
      ...(canTrace() ? [{ term: "History", description: linkButton("View", `History of ${withSerial(item.name, item.serial)}`, () => void section.openHistory(withSerial(item.name, item.serial), item.id)) }] : [])
    ]),
    actionsFor: (item) => canManage() ? [
      ...(item.assigned_to ? [["Return", () => openReturn(item)], ["Reassign", () => openIssue(item)]] : [["Issue", () => openIssue(item)]]),
      ["Work order", () => openOrderForm({ section, data, rpc, item })],
      ["Edit", () => openEdit(item)],
      ...(data.control ? [["Remove", () => openRemove(item)]] : [])
    ] : canRequest() ? requestActions(item) : []
  };
}
