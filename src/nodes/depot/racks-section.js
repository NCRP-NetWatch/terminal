import { actionBar, button, compose, element, orEmpty, part, slot } from "../../ui/dom.js";
import { createPicker } from "../../ui/navigation.js";
import { groupModels, holderLabel, modelKey, orderCode, serialLabel, stockTone } from "../../rules/armory.js";
import { createItemActions } from "./item-actions.js";
import { pip, thumbnail } from "./item-fields.js";
import { createStockSection } from "./stock-section.js";

export function createRacksSection(context) {
  const { rootEl, getRows } = context;
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const unitEl = element("div", "stack");
  let sharedNotes;
  const models = createPicker({ keyOf: (model) => model.key, onPick: renderModel });
  const units = createPicker({ keyOf: (item) => item.id, onPick: renderUnit });

  const section = createStockSection({
    ...context,
    noun: "armory items",
    all: { icon: "armory", label: "ALL" },
    search: "Search item, serial, or agent…",
    draw: (shown, emptyText) => listEl.replaceChildren(...orEmpty(models.draw(groupModels(getRows(), shown), modelSlot), emptyText)),
    onAdd: () => actions.openAdd("item")
  });
  const select = (id, name) => {
    models.select(modelKey(name));
    units.select(id);
  };
  const actions = createItemActions({ ...context, section, onSaved: select });

  const modelSlot = (model) => slot({
    title: model.name,
    label: `${model.name}, ${model.available} of ${model.units.length} in depot`,
    tone: stockTone(model),
    visual: thumbnail(model.name, model.category),
    detail: compose("span", "pips", ...model.units.map(pip)),
    count: model.available,
    total: `/${model.units.length}`
  });

  function unitEntry(item) {
    const entry = button("", null, "pick");
    entry.append(pip(item), element("strong", "", serialLabel(item)), element("span", "data-label", [holderLabel(item), ...item.orders.map(orderCode)].join(" · ")));
    return entry;
  }

  function renderModel(model) {
    detailEl.hidden = !model;
    if (!model) return;
    sharedNotes = model.notes;
    detailEl.replaceChildren(
      compose("header", "sheet-head", element("span", "data-label", model.category), element("h3", "", model.name), model.notes && element("p", "form-note", model.notes)),
      compose("p", "count-line", element("b", "", model.available), element("span", "", "in depot"), element("span", "data-label", `${model.units.length} on record`)),
      element("h4", "block-heading", "SERIALS"),
      compose("div", "pick-list", ...units.draw(model.shown, unitEntry)),
      unitEl
    );
  }

  function renderUnit(item) {
    if (!item) return;
    unitEl.replaceChildren(...actionBar(actions.actionsFor(item)), actions.readoutFor(item), ...(item.notes && !sharedNotes ? [element("p", "note-text", item.notes)] : []));
  }

  return {
    ...section,
    reveal(item) {
      section.showAll();
      select(item.id, item.name);
    }
  };
}
