import { cell, compose, element, itemVisual, linkButton } from "../../ui/dom.js";
import { clipText } from "../../rules/format.js";
import { ARMORY_CATEGORIES, armoryImageOf, categoryIcon, describeOrder, isVehicle, modelKey, rankLimitLabel, unitState, withSerial } from "../../rules/armory.js";
import { toOptions } from "./stock-section.js";

const NONE = { value: "", label: "None" };
export const NOTES_FIELD = { name: "notes", label: "Notes", type: "textarea", rows: 2, maxLength: 500 };

export const purchaseField = (purchases) => ({ name: "purchase_id", label: "Purchase ID", type: "select", options: [NONE, ...purchases.map(({ purchase_id: value, memo }) => ({ value, label: clipText(`${value} · ${memo}`, 64) }))] });

export const itemFields = ({ ranks, purchases, control }, item, categories = ARMORY_CATEGORIES) => [
  { name: "name", label: "Item", list: "depotItemSuggestions", maxLength: 80, required: true, wide: true },
  ...(categories.length > 1 ? [{ name: "category", label: "Category", type: "select", options: toOptions(categories) }] : []),
  { name: "serial", label: "Serial", maxLength: 40 },
  ...(control ? [{ name: "minimum_rank", label: "Rank limit", type: "select", options: [NONE, ...ranks.slice(1).map((value) => ({ value, label: rankLimitLabel(ranks, value) }))] }] : []),
  { ...purchaseField(purchases), wide: true },
  NOTES_FIELD
].map((field) => ({ ...field, value: item[field.name] ?? "" }));

export const itemArgs = (values) => ({ p_category: values.category, p_name: values.name, p_notes: values.notes, p_minimum_rank: values.minimum_rank, p_purchase_id: values.purchase_id });

export const thumbnail = (name, category) => itemVisual({ image: armoryImageOf(name), icon: categoryIcon(category) });
export const itemLink = (item, label, openItem) => item ? linkButton(label, `Open the record for ${withSerial(item.name, item.serial)}`, () => openItem(item)) : label;
export const ledgerItem = (name, category, label, detail) => cell(compose("div", "ledger-item", thumbnail(name, category), compose("div", "ledger-name", element("strong", "", label), detail && element("small", "", detail))));
export const orderLink = (order, openOrder) => linkButton(describeOrder(order), `Open ${describeOrder(order)}`, () => openOrder(order));
export const placeOf = (category) => isVehicle(category) ? "the Garage" : "the Armory";

export function pip(item) {
  const node = element("i", "pip");
  node.dataset.state = unitState(item);
  return node;
}

export function createKnownFill(data, name) {
  let last = modelKey(name);
  const filled = {};
  return (values, form) => {
    const key = modelKey(values.name);
    if (key === last) return;
    last = key;
    const known = data.items.find((item) => modelKey(item.name) === key);
    if (!known) return;
    const { category } = form.elements;
    form.elements.name.value = known.name;
    if (category && [...category.options].some((option) => option.value === known.category)) category.value = known.category;
    for (const field of ["minimum_rank", "notes"]) {
      const input = form.elements[field];
      if (input && [filled[field], ""].includes(input.value.trim())) input.value = filled[field] = known[field] ?? "";
    }
  };
}
