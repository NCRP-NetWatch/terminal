import { button, cell, columnsOf, compose, element, gauge, linkButton, noteRow, orEmpty, part, rowGroup, toned } from "../../ui/dom.js";
import { renderForm, showField } from "../../ui/forms.js";
import { reloadIfRefused, sendEach } from "../../db.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { foldText, formatCount, formatList, plural, toOptions } from "../../rules/format.js";
import { PART_CATEGORIES, PART_VIEWS, shortfall, viewStats } from "../../rules/armory.js";
import { setOptions } from "../../ui/fields.js";
import { NOTES_FIELD, ledgerItem, partThumbnail, purchaseField } from "./item-fields.js";
import { savePicture } from "./models.js";
import { createStockSection, wholeNumber } from "../../ui/stock-section.js";

const CATEGORY_FIELD = { name: "category", label: "Category", type: "select", options: toOptions(PART_CATEGORIES) };
const NAME_FIELD = { name: "name", label: "Part", maxLength: 80, required: true };
const QUANTITY_FIELD = { name: "quantity", label: "Quantity", type: "number", min: 1, step: 1, required: true };
const SOURCE_FIELD = { name: "reason", label: "Source", maxLength: 500, required: true };
const RECOUNT_FIELD = { name: "reason", label: "Reason for the new count", type: "textarea", rows: 2, maxLength: 500, required: true };
const MINIMUM_FIELD = { name: "minimum", label: "Keep at least", type: "number", min: 0, step: 1 };
const inStock = ({ quantity }) => `${formatCount(quantity)} in stock`;
const moved = (name, quantity, action) => `${name} ×${formatCount(quantity)} ${action}.`;

export function createPartsSection(context) {
  const { rootEl, data, rpc, images, canManage, canTrace } = context;
  const findPart = (name) => data.parts.find((entry) => foldText(entry.name) === foldText(name));
  const receiveArgs = (values) => ({ p_category: values.category, p_name: values.name, p_quantity: wholeNumber(values.quantity), p_reason: values.reason, p_notes: values.notes, p_purchase_id: values.purchase_id });

  const listEl = part(rootEl, "list");
  const intakeEl = part(rootEl, "intake");
  const section = createStockSection({
    ...context,
    noun: "parts",
    views: PART_VIEWS,
    search: "Search part or notes…",
    searchFields: (entry) => [entry.name, entry.notes],
    getRows: () => data.parts,
    stats: (parts) => viewStats(PART_VIEWS.slice(0, -1), parts),
    draw(shown, emptyText) {
      const unfiltered = shown.length === data.parts.length;
      const groups = PART_CATEGORIES.map((category) => ({ ...category, rows: shown.filter((entry) => entry.category === category.id) })).filter(({ rows }) => rows.length || unfiltered);
      intakeEl.hidden = !canManage();
      setOptions(intakeForm.elements.purchase_id, purchaseField(data.purchases).options);
      part(rootEl, "ledger").hidden = !shown.length;
      part(rootEl, "empty").replaceChildren(...(shown.length ? [] : orEmpty([], emptyText)));
      listEl.tHead.rows[0].lastElementChild.hidden = !canManage();
      listEl.replaceChildren(listEl.tHead, ...groups.map(ledgerBody));
    }
  });

  const intakeForm = renderForm({
    submitLabel: "Receive parts",
    fields: [{
      name: "parts", label: "Parts in this delivery", type: "rows", addLabel: "Add part", required: true,
      columns: [{ ...NAME_FIELD, list: "depotPartSuggestions" }, CATEGORY_FIELD, QUANTITY_FIELD, { ...NOTES_FIELD, type: "text" }],
      onRowCreate: ({ inputs: { name, category } }) => name.addEventListener("change", () => { category.value = findPart(name.value)?.category ?? category.value; })
    }, SOURCE_FIELD, purchaseField([])],
    async onSubmit({ parts, reason, purchase_id }) {
      await sendEach(rpc, "armory_part_receive", parts.map((row) => receiveArgs({ ...row, reason, purchase_id }))).catch(reloadIfRefused(context.refresh));
      intakeForm.querySelector("[data-rows]").entries.reset();
      intakeForm.reset();
      await section.settle(`${formatList(parts.map(({ name, quantity }) => `${findPart(name)?.name ?? name} ×${formatCount(quantity)}`))} received.`);
    }
  });
  intakeForm.setAttribute("aria-label", "Receive parts");
  intakeEl.append(intakeForm);

  function ledgerBody({ icon, label, rows }) {
    const columns = columnsOf(listEl) - !canManage();
    return rowGroup({ label, icon, count: plural(rows.length, "kind"), columns }, rows.length ? rows.map(ledgerRow) : [noteRow(`No ${label.toLowerCase()} recorded.`, columns)]);
  }

  function ledgerRow(entry) {
    const need = shortfall(entry);
    const row = toned(element("tr"), need || !entry.quantity ? "warning" : undefined);
    const name = canTrace() ? linkButton(entry.name, `History of ${entry.name}`, () => void section.openHistory(entry.name, entry.id)) : entry.name;
    const stock = cell(element("b", "", formatCount(entry.quantity)), "ledger-count");
    if (entry.minimum) stock.append(element("small", "", need ? `Need ${formatCount(need)}` : `Minimum ${formatCount(entry.minimum)}`));
    row.append(ledgerItem(partThumbnail(images, entry), name, entry.notes), cell(gauge(entry.quantity, entry.quantity + entry.on_orders)), stock, cell(element("span", "", formatCount(entry.on_orders)), "ledger-count"), cell(getWorldDateLabel(entry.updated_at, "—")));
    if (canManage()) {
      const choices = [["Receive", openReceive], ...(entry.quantity ? [["Use", openUse]] : []), ["Edit", openEdit], ...(data.control ? [["Remove", openRemove]] : [])];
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
      run: (values) => rpc("armory_part_receive", receiveArgs({ ...entry, ...values, notes: "" })),
      done: ({ quantity }) => moved(entry.name, quantity, "received")
    });
  }

  function openUse(entry) {
    section.openChange(entry.name, {
      submitLabel: "Use parts",
      note: `${inStock(entry)}. Add parts for a work order from the order itself, in Workshop.`,
      fields: [{ ...QUANTITY_FIELD, max: entry.quantity }],
      run: ({ quantity, reason }) => rpc("armory_part_use", { p_part_id: entry.id, p_quantity: wholeNumber(quantity), p_reason: reason }),
      done: ({ quantity }) => moved(entry.name, quantity, "used")
    });
  }

  function openEdit(entry) {
    const recounted = ({ quantity }) => quantity !== String(entry.quantity);
    section.openChange(entry.name, {
      submitLabel: "Save part",
      note: "Correct the details of the part. A change to the stock count must state its reason. Every change is entered in the depot log.",
      reasonLabel: null,
      fields: [...[CATEGORY_FIELD, NAME_FIELD, { ...QUANTITY_FIELD, label: "Stock count", min: 0 }, MINIMUM_FIELD, NOTES_FIELD].map((field) => ({ ...field, value: entry[field.name] ?? "" })), images.field("Picture", { profile: "item" }), RECOUNT_FIELD],
      onChange: (values, form) => showField(form, "reason", recounted(values)),
      async run(values) {
        const changed = recounted(values) || ["category", "name", "notes", "minimum"].some((key) => values[key] !== String(entry[key] ?? ""));
        if (changed || !values.image) await rpc("armory_part_update", {
          p_part_id: entry.id,
          p_category: values.category,
          p_name: values.name,
          p_notes: values.notes,
          p_minimum: wholeNumber(values.minimum || 0, 0),
          ...(recounted(values) ? { p_quantity: wholeNumber(values.quantity, 0), p_reason: values.reason } : {})
        });
        return savePicture(images, "part", entry.number, values.image);
      },
      done: ({ name }, missed) => `${name} updated.${missed}`
    });
  }

  function openRemove(entry) {
    section.openChange(entry.name, {
      submitLabel: "Remove part",
      note: `${inStock(entry)}. Remove this part from the record? Its history stays in the depot log.${entry.on_orders ? ` The ${formatCount(entry.on_orders)} on open work orders stay on those orders.` : ""}`,
      run: ({ reason }) => rpc("armory_part_remove", { p_part_id: entry.id, p_reason: reason }),
      done: () => `${entry.name} removed from stock.`
    });
  }

  return section;
}
