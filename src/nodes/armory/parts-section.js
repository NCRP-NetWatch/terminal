import { button, cell, compose, element, linkButton, part, toned } from "../../ui/dom.js";
import { renderForm } from "../../ui/forms.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { foldText, formatCount, plural } from "../../rules/format.js";
import { PART_CATEGORIES, PART_VIEWS, shortfall } from "../../rules/armory.js";
import { setOptions } from "../../ui/fields.js";
import { purchaseField } from "./item-fields.js";
import { createStockSection, orEmpty, toOptions, wholeNumber } from "./stock-section.js";

const CATEGORY_FIELD = { name: "category", label: "Category", type: "select", options: toOptions(PART_CATEGORIES) };
const NAME_FIELD = { name: "name", label: "Part", maxLength: 80, required: true };
const QUANTITY_FIELD = { name: "quantity", label: "Quantity", type: "number", min: 1, step: 1, required: true };
const SOURCE_FIELD = { name: "reason", label: "Source", maxLength: 500, required: true };
const NOTES_FIELD = { name: "notes", label: "Notes", type: "textarea", rows: 2, maxLength: 500 };
const RECOUNT_FIELD = { name: "reason", label: "Reason for the new count", type: "textarea", rows: 2, maxLength: 500 };
const MINIMUM_FIELD = { name: "minimum", label: "Keep at least", type: "number", min: 0, step: 1 };
const inStock = ({ quantity }) => `${formatCount(quantity)} in stock`;
const moved = (name, quantity, action) => `${name} ×${formatCount(quantity)} ${action}.`;

export function createPartsSection({ data, rpc, ...context }) {
  const findPart = (name) => data.parts.find((entry) => foldText(entry.name) === foldText(name));
  const receive = (values) => rpc("armory_part_receive", { p_category: values.category, p_name: values.name, p_quantity: wholeNumber(values.quantity), p_reason: values.reason, p_notes: values.notes, p_purchase_id: values.purchase_id });

  const listEl = part(context.rootEl, "list");
  const intakeEl = part(context.rootEl, "intake");
  const matchCategory = ({ name }, form) => {
    const known = findPart(name);
    if (known) form.elements.category.value = known.category;
  };

  const section = createStockSection({
    ...context,
    data,
    rpc,
    noun: "parts",
    views: PART_VIEWS,
    search: "Search part or notes…",
    searchFields: (entry) => [entry.name, entry.notes],
    getRows: () => data.parts,
    stats: (parts) => [
      ["On record", parts.length],
      ["In stock", parts.filter((entry) => entry.quantity).length],
      ["Out of stock", parts.filter((entry) => !entry.quantity).length],
      ["Below minimum", parts.filter(shortfall).length]
    ],
    draw(shown, emptyText) {
      const bodies = PART_CATEGORIES.map((category) => [category, shown.filter((entry) => entry.category === category.id)]).filter(([, rows]) => rows.length).map(([category, rows]) => ledgerBody(category, rows));
      intakeEl.hidden = !context.canManage();
      setOptions(intakeForm.elements.purchase_id, purchaseField(data.purchases).options);
      part(context.rootEl, "ledger").hidden = !bodies.length;
      part(context.rootEl, "empty").replaceChildren(...(bodies.length ? [] : orEmpty([], emptyText)));
      listEl.tHead.rows[0].lastElementChild.hidden = !context.canManage();
      listEl.replaceChildren(listEl.tHead, ...bodies);
    }
  });

  const intakeForm = renderForm({
    submitLabel: "Receive parts",
    fields: [CATEGORY_FIELD, { ...NAME_FIELD, list: "armoryPartSuggestions" }, QUANTITY_FIELD, SOURCE_FIELD, purchaseField([]), { ...NOTES_FIELD, type: "text" }],
    onChange: matchCategory,
    async onSubmit(values) {
      await receive(values);
      intakeForm.reset();
      intakeForm.elements.category.value = values.category;
      await section.settle(moved(findPart(values.name)?.name ?? values.name, values.quantity, "received"));
    }
  });
  intakeForm.setAttribute("aria-label", "Receive parts");
  intakeEl.append(intakeForm);

  function ledgerBody({ icon, label }, rows) {
    const body = element("tbody");
    const bar = element("div", "group-head", label);
    bar.append(element("span", "data-label", plural(rows.length, "kind")));
    bar.dataset.icon = icon;
    const head = Object.assign(element("th", "", bar), { colSpan: listEl.tHead.rows[0].cells.length - !context.canManage(), scope: "rowgroup" });
    body.append(element("tr", "", head), ...rows.map((entry) => ledgerRow(entry, icon)));
    return body;
  }

  function ledgerRow(entry, icon) {
    const need = shortfall(entry);
    const row = toned(element("tr"), need || !entry.quantity ? "warning" : undefined);
    const socket = element("span", "socket");
    socket.dataset.icon = icon;
    const name = compose("div", "ledger-name", element("strong", "", context.canManage() ? linkButton(entry.name, `History of ${entry.name}`, () => void section.openHistory(entry.name, entry.id)) : entry.name), entry.notes && element("small", "", entry.notes));
    const stock = cell(element("b", "", formatCount(entry.quantity)), "ledger-count");
    if (entry.minimum) stock.append(element("small", "", need ? `Need ${formatCount(need)}` : `Minimum ${formatCount(entry.minimum)}`));
    const onHand = entry.quantity + entry.on_orders;
    const gauge = element("span", "gauge");
    gauge.style.setProperty("--fill", `${onHand ? entry.quantity / onHand * 100 : 0}%`);
    gauge.dataset.empty = String(!onHand);
    row.append(cell(compose("div", "ledger-item", socket, name)), cell(gauge), stock, cell(element("span", "", formatCount(entry.on_orders)), "ledger-count"), cell(getWorldDateLabel(entry.updated_at, "—")));
    if (context.canManage()) {
      const choices = [["Receive", openReceive], ...(entry.quantity ? [["Use", openUse]] : []), ["Edit", openEdit], ["Remove", openRemove]];
      row.append(cell(compose("div", "button-row", ...choices.map(([text, open]) => button(text, () => open(entry))))));
    }
    return row;
  }

  function openReceive(entry) {
    section.openChange(entry.name, {
      submitLabel: "Receive parts",
      note: `${inStock(entry)}.${shortfall(entry) ? ` ${formatCount(shortfall(entry))} more brings it to the minimum of ${formatCount(entry.minimum)}.` : ""}`,
      fields: [{ ...QUANTITY_FIELD, value: shortfall(entry) || "" }, purchaseField(data.purchases)],
      reasonLabel: SOURCE_FIELD.label,
      run: async (values) => receive({ ...entry, ...values, notes: "" }),
      done: ({ quantity }) => moved(entry.name, quantity, "received")
    });
  }

  function openUse(entry) {
    section.openChange(entry.name, {
      submitLabel: "Use parts",
      note: `${inStock(entry)}. Add parts for a work order from the order itself, in Workshop.`,
      fields: [{ ...QUANTITY_FIELD, max: entry.quantity }],
      run: async ({ quantity, reason }) => rpc("armory_part_use", { p_part_id: entry.id, p_quantity: wholeNumber(quantity), p_reason: reason }),
      done: ({ quantity }) => moved(entry.name, quantity, "used")
    });
  }

  function openEdit(entry) {
    const recounted = ({ quantity }) => quantity !== String(entry.quantity);
    section.openChange(entry.name, {
      submitLabel: "Save part",
      note: "Correct the part's details. Changing the stock count needs a reason. Changes are recorded in the armory log.",
      reasonLabel: null,
      fields: [...[CATEGORY_FIELD, NAME_FIELD, { ...QUANTITY_FIELD, label: "Stock count", min: 0 }, MINIMUM_FIELD, NOTES_FIELD].map((field) => ({ ...field, value: entry[field.name] ?? "" })), RECOUNT_FIELD],
      onChange: (values, form) => { form.elements.reason.closest("label").hidden = !recounted(values); },
      run: async (values) => {
        if (recounted(values) && !values.reason) throw new Error(`${RECOUNT_FIELD.label} is required.`);
        return rpc("armory_part_update", {
          p_part_id: entry.id,
          p_category: values.category,
          p_name: values.name,
          p_notes: values.notes,
          p_minimum: wholeNumber(values.minimum || 0, 0),
          ...(recounted(values) ? { p_quantity: wholeNumber(values.quantity, 0), p_reason: values.reason } : {})
        });
      },
      done: ({ name }) => `${name} updated.`
    });
  }

  function openRemove(entry) {
    section.openChange(entry.name, {
      submitLabel: "Remove part",
      note: `${inStock(entry)}. Remove this part from the record? Its history stays in the armory log.${entry.on_orders ? ` The ${formatCount(entry.on_orders)} on open work orders stay on those orders.` : ""}`,
      run: ({ reason }) => rpc("armory_part_remove", { p_part_id: entry.id, p_reason: reason }),
      done: () => `${entry.name} removed from stock.`
    });
  }

  return section;
}
