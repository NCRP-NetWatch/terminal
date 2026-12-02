import { actionBar, button, compose, element, itemVisual, part, toned } from "../../ui/dom.js";
import { ITEM_VIEWS, armoryImageOf, groupModels, holderLabel, itemSearchFields, itemStats, modelKey, orderCode, stockTone } from "../../rules/armory.js";
import { createItemActions } from "./item-actions.js";
import { itemIcon, pip } from "./item-fields.js";
import { createPicker, createStockSection, orEmpty } from "./stock-section.js";

export function createRacksSection(context) {
  const { rootEl, data, groups, getUserId } = context;
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const unitEl = element("div", "stack");
  let sharedNotes;
  const models = createPicker({ keyOf: (model) => model.key, onPick: renderModel });
  const units = createPicker({ keyOf: (item) => item.id, onPick: renderUnit });
  const getRows = () => data.items.filter((item) => groups.some((entry) => entry.id === item.category));

  const section = createStockSection({
    ...context,
    noun: "armory items",
    all: { icon: "armory", label: "ALL" },
    views: ITEM_VIEWS,
    search: "Search item, serial, or agent…",
    searchFields: itemSearchFields,
    getRows,
    stats: (items) => itemStats(items, getUserId()),
    draw: (shown, emptyText) => listEl.replaceChildren(...orEmpty(models.draw(groupModels(getRows(), shown), modelSlot), emptyText)),
    onAdd: () => actions.openAdd("item")
  });
  const select = (id, name) => {
    models.select(modelKey(name));
    units.select(id);
  };
  const actions = createItemActions({ ...context, section, onSaved: select });

  function modelSlot(model) {
    const slot = toned(button("", null, "slot"), stockTone(model));
    slot.setAttribute("aria-label", `${model.name}, ${model.available} of ${model.units.length} in armory`);
    slot.append(
      element("strong", "", model.name),
      itemVisual({ image: armoryImageOf(model.name), icon: itemIcon(model.category) }),
      compose("span", "pips", ...model.units.map(pip)),
      compose("span", "slot-count", element("b", "", model.available), `/${model.units.length}`)
    );
    return slot;
  }

  function unitEntry(item) {
    const entry = button("", null, "pick");
    entry.append(pip(item), element("strong", "", item.serial ?? "No serial"), element("span", "data-label", [holderLabel(item), ...item.orders.map(orderCode)].join(" · ")));
    return entry;
  }

  function renderModel(model) {
    detailEl.hidden = !model;
    if (!model) return;
    sharedNotes = model.notes;
    detailEl.replaceChildren(
      compose("header", "sheet-head", element("span", "data-label", model.category), element("h3", "", model.name), model.notes && element("p", "form-note", model.notes)),
      compose("p", "count-line", element("b", "", model.available), element("span", "", "in armory"), element("span", "data-label", `${model.units.length} on record`)),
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
