import { ARMORY_CATEGORIES, ORDER_KINDS, describeOrder, groupModels, isBuild, modelKey, modelUnits, requesterName, unitLabel, withCount, withSerial } from "../../rules/armory.js";
import { agentLabel, formatList, personOptions, toOptions } from "../../rules/format.js";
import { showField } from "../../ui/forms.js";
import { createKnownFill, purchaseField } from "./item-fields.js";
import { wholeNumber } from "../../ui/stock-section.js";

const WORK_LENGTH = 500;
const WORK_FIELD = { name: "details", label: "Work", type: "textarea", rows: 3, maxLength: WORK_LENGTH, required: true };

function assigneeField(people, { assigned_to: value, assignee_name: name }) {
  const missing = value && !people.some((person) => person.user_id === value);
  return { name: "assignee", label: "Assigned to", type: "select", value: value ?? "", options: [{ value: "", label: "Unassigned" }, ...(missing ? [{ value, label: agentLabel(name) }] : []), ...personOptions(people)] };
}

const quantityField = (value) => ({ name: "quantity", label: "Quantity", type: "number", min: 1, max: 50, step: 1, value: String(value) });
const unitsField = (units, value) => units.length > 1 ? [{ name: "units", label: "Units", type: "checkboxes", value, options: units.map((unit) => ({ value: unit.id, label: unitLabel(unit) })) }] : [];

export const orderFields = (data, order, units) => [
  ...(isBuild(order) ? [quantityField(order.units.length)] : unitsField(units, order.units.map((unit) => unit.item_id))),
  assigneeField(data.assignees, order),
  { ...purchaseField(data.purchases), value: order.purchase_id ?? "" },
  { ...WORK_FIELD, value: order.details }
];

export function orderArgs(build, values, fallback) {
  const units = values.units ?? fallback;
  if (!build && !units.length) throw new Error("Choose at least one unit.");
  return { p_details: values.details, p_assigned_to: values.assignee || null, p_purchase_id: values.purchase_id, p_item_ids: build ? null : units, ...(build ? { p_quantity: wholeNumber(values.quantity) } : {}) };
}

function showUnits(form, items, model) {
  const group = form.querySelector(".field-checks");
  const inputs = [...group.querySelectorAll("input")];
  const shown = inputs.filter((input) => modelKey(items.find(({ id }) => id === input.value).name) === model);
  for (const input of inputs) {
    input.closest("label").hidden = !shown.includes(input);
    input.checked = shown.includes(input) && (input.checked || shown.length === 1);
  }
  group.hidden = shown.length < 2;
}

export function openOrderForm({ section, data, rpc, item, onOpened }) {
  const fillKnown = createKnownFill(data);
  const units = item ? modelUnits(data.items, item.name) : data.items;
  const repairs = item?.requests.filter(({ kind }) => kind === "REPAIR") ?? [];
  const kinds = item ? ORDER_KINDS.filter(({ id }) => id !== "BUILD").reverse() : ORDER_KINDS;
  const draft = { units: item ? [{ item_id: item.id }] : [], details: repairs.map(({ reason }) => reason).join("\n").slice(0, WORK_LENGTH) };
  section.openChange(item ? withSerial(item.name, item.serial) : "Open work order", {
    code: item && "WORK ORDER",
    submitLabel: "Open work order",
    note: [
      item?.orders.length ? `${formatList(item.orders.map(describeOrder))} already open on this item.` : "",
      repairs.length ? `Opening a repair order approves the request from ${formatList(repairs.map(requesterName))}.` : ""
    ].filter(Boolean).join(" "),
    reasonLabel: null,
    fields: [
      { name: "kind", label: "Type", type: "select", options: toOptions(kinds) },
      ...(item ? [] : [
        { name: "model", label: "Item", type: "select", options: [{ value: "", label: "Choose item" }, ...groupModels(units, units).map((model) => ({ value: model.key, label: withCount(model.name, model.units.length) }))], required: true },
        { name: "category", label: "Category", type: "select", options: toOptions(ARMORY_CATEGORIES) },
        { name: "name", label: "Item to build", list: "depotItemSuggestions", maxLength: 80, required: true },
        quantityField(1)
      ]),
      ...orderFields(data, draft, units)
    ],
    onChange: (values, form) => {
      if (item) return;
      const build = isBuild(values);
      for (const name of ["category", "name", "quantity"]) showField(form, name, build);
      showField(form, "model", !build);
      if (units.length > 1) showUnits(form, units, build ? undefined : values.model);
      fillKnown(values, form);
    },
    run: async (values) => {
      const build = isBuild(values);
      const id = await rpc("armory_order_open", { p_kind: values.kind, ...orderArgs(build, values, units.map((unit) => unit.id)), ...(build ? { p_category: values.category, p_name: values.name } : {}) });
      onOpened?.(id);
    },
    done: (values) => `Work order opened for ${isBuild(values) ? withCount(values.name, Number(values.quantity)) : withCount((item ?? units.find((unit) => modelKey(unit.name) === values.model)).name, values.units?.length)}.`
  });
}
