import { ARMORY_CATEGORIES, MODEL_CATEGORIES, ORDER_KINDS, describeOrder, isBuild, modelUnits, requesterName, unitLabel, withCount, withSerial } from "../../rules/armory.js";
import { agentLabel, formatList, personOptions, toOptions } from "../../rules/format.js";
import { showField } from "../../ui/forms.js";
import { purchaseField } from "./item-fields.js";
import { chosenModel, isNewModel, modelFields, modelLabel, modelPick, showModelFields } from "./models.js";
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
  const shown = inputs.filter((input) => String(items.find(({ id }) => id === input.value).model_id) === model);
  for (const input of inputs) {
    input.closest("label").hidden = !shown.includes(input);
    input.checked = shown.includes(input) && (input.checked || shown.length === 1);
  }
  group.hidden = shown.length < 2;
}

export function openOrderForm({ section, data, rpc, item, onOpened }) {
  const units = item ? modelUnits(data.items, item.model_id) : data.items;
  const repairs = item?.requests.filter(({ kind }) => kind === "REPAIR") ?? [];
  const kinds = item ? ORDER_KINDS.filter(({ id }) => id !== "BUILD").reverse() : ORDER_KINDS;
  const stocked = data.models.filter(({ id }) => modelUnits(units, id).length);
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
        { name: "stocked", label: "Item", type: "select", wide: true, searchable: true, options: [{ value: "", label: "Choose item" }, ...stocked.map(({ id, label }) => ({ value: String(id), label: withCount(label, modelUnits(units, id).length) }))], required: true },
        modelPick(data, ARMORY_CATEGORIES, { label: "Model to build" }),
        ...modelFields(data, MODEL_CATEGORIES),
        quantityField(1)
      ]),
      ...orderFields(data, draft, units)
    ],
    onChange: (values, form) => {
      if (item) return;
      const build = isBuild(values);
      for (const name of ["model", "quantity"]) showField(form, name, build);
      showField(form, "stocked", !build);
      showModelFields(values, form, MODEL_CATEGORIES, build && isNewModel(values));
      if (units.length > 1) showUnits(form, units, build ? undefined : values.stocked);
    },
    run: async (values) => {
      const build = isBuild(values);
      const id = await rpc("armory_order_open", { p_kind: values.kind, ...orderArgs(build, values, units.map((unit) => unit.id)), p_model: build ? chosenModel(values, MODEL_CATEGORIES) : null });
      onOpened?.(id);
    },
    done: (values) => `Work order opened for ${isBuild(values) ? withCount(modelLabel(data, values), Number(values.quantity)) : withCount(item?.name ?? stocked.find(({ id }) => String(id) === values.stocked).label, values.units?.length)}.`
  });
}
