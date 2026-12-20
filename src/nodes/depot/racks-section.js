import { actionBar, blockHeading, compose, element, part, pick, sheetHead, slot } from "../../ui/dom.js";
import { createPicker } from "../../ui/navigation.js";
import { groupModels, holderLabel, modelKey, orderCode, rankGroups, serialLabel, stockTone } from "../../rules/armory.js";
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
    draw(shown, emptyText) {
      const racks = groupModels(getRows(), shown);
      const groups = rankGroups(racks, context.data.ranks, (model) => model.units[0]);
      models.drawList(listEl, { groups, entry: modelSlot, emptyText });
    },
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
    total: ` of ${model.units.length} in depot`
  });

  const unitEntry = (item) => pick(serialLabel(item), [holderLabel(item), ...item.orders.map(orderCode)].join(" · "), pip(item));

  function renderModel(model) {
    detailEl.hidden = !model;
    if (!model) return;
    sharedNotes = model.notes;
    detailEl.replaceChildren(
      sheetHead(model.category, model.name, model.notes && element("p", "form-note", model.notes)),
      compose("p", "count-line", element("b", "", model.available), element("span", "", "in depot"), element("span", "data-label", `${model.units.length} on record`)),
      blockHeading(model.shown.length === model.units.length ? "Serials" : `Matching serials (${model.shown.length})`),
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
