import { linkButton, readout } from "../../ui/dom.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { DAEMON_CATEGORY, MODEL_CATEGORIES, describeOrder, describeRequest, holderLabel, mayHold, rankLimitLabel, withCount, withSerial } from "../../rules/armory.js";
import { assignItem, openIssueForm } from "./issue-form.js";
import { NOTES_FIELD, SERIAL_FIELD, orderLink, placeOf, purchaseField, serialsField, serialsOf } from "./item-fields.js";
import { chosenModel, isNewModel, modelFields, modelLabel, modelPick, savePicture, showModelFields } from "./models.js";
import { openOrderForm } from "./order-form.js";

export function createItemActions({ groups, data, rpc, images, text, canManage, canTrace, canRequest, getAccess, section, openOrder, openRequest, onSaved }) {
  const openChange = (item, change) => section.openChange(withSerial(item.name, item.serial), change);

  function openAdd(noun, last) {
    const daemons = groups.every(({ codex }) => codex);
    const offered = groups.filter(({ codex }) => !codex);
    const known = { category: section.getGroup(), ...last?.values, serial: "" };
    section.openChange(`Add ${noun}s`, {
      submitLabel: `Add ${noun}s`,
      note: [last && `${last.message} Add more, or close.`, "One unit is added for each serial. With no serial, one unit is added without one."].filter(Boolean).join(" "),
      reasonLabel: null,
      focus: last && "serial",
      fields: [
        modelPick(data, groups, daemons ? { label: "Daemon" } : {}),
        ...(daemons ? [] : modelFields(data, offered, images)),
        serialsField("one unit each"),
        { ...purchaseField(data.purchases), wide: true },
        { ...NOTES_FIELD, label: "Notes on these units" }
      ].map((field) => field.type === "file" ? field : { ...field, value: known[field.name] ?? "" }),
      onChange: (values, form) => { if (!daemons) showModelFields(values, form, offered, isNewModel(values)); },
      async run(values) {
        const serials = serialsOf(values.serial);
        const name = modelLabel(data, values);
        const saved = await rpc("armory_add", { p_model: chosenModel(values, offered), p_serials: serials.length ? serials : [""], p_notes: values.notes, p_purchase_id: values.purchase_id });
        const missed = isNewModel(values) ? await savePicture(images, "model", saved.model_id, values.image) : "";
        onSaved(saved.item_ids.at(-1), saved.model_id);
        return { model: String(saved.model_id), message: `${withCount(name, saved.item_ids.length)} added to ${placeOf(groups[0].id)}.${missed}` };
      },
      done: (_, { message }) => message,
      after: ({ purchase_id }, { model, message }) => openAdd(noun, { values: { model, purchase_id }, message })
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
    const scope = item.category === DAEMON_CATEGORY.id ? [DAEMON_CATEGORY] : MODEL_CATEGORIES;
    const field = modelPick(data, scope);
    openChange(item, {
      submitLabel: "Save item",
      note: "These details belong to this unit alone. The name, type, rank limit and picture belong to its model. Changes are recorded in the depot log.",
      reasonLabel: null,
      fields: [{ ...field, options: field.options.filter(({ value }) => Number(value)) }, SERIAL_FIELD, purchaseField(data.purchases), NOTES_FIELD].map((entry) => ({ ...entry, value: entry.name === "model" ? String(item.model_id) : item[entry.name] ?? "" })),
      async run(values) {
        await rpc("armory_update", { p_item_id: item.id, p_model_id: Number(values.model), p_serial: values.serial, p_notes: values.notes, p_purchase_id: values.purchase_id });
        onSaved(item.id, Number(values.model));
        return data.models.find(({ id }) => id === Number(values.model));
      },
      done: (_, { label, category }) => `${label} updated${groups.some((entry) => entry.id === category) ? "" : ` and moved to ${placeOf(category)}`}.`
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
