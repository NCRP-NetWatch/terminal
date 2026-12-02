import { actionBar, button, compose, element, part, stage, toned } from "../../ui/dom.js";
import { ITEM_VIEWS, holderLabel, itemSearchFields, itemStats, unitTone } from "../../rules/armory.js";
import { createItemActions } from "./item-actions.js";
import { thumbnail } from "./item-fields.js";
import { createPicker, createStockSection, orEmpty } from "./stock-section.js";

const CAPTION_LENGTH = 60;

export function createGarageSection(context) {
  const { rootEl, data, groups, getAccess } = context;
  const bayEl = part(rootEl, "bay");
  const listEl = part(rootEl, "list");
  const stageEl = part(rootEl, "stage");
  const detailEl = part(rootEl, "detail");
  const vehicles = createPicker({ keyOf: (item) => item.id, onPick: renderVehicle });

  const section = createStockSection({
    ...context,
    noun: "vehicles",
    views: ITEM_VIEWS,
    search: "Search vehicle, serial, or agent…",
    searchFields: itemSearchFields,
    getRows: () => data.items.filter((item) => groups.some((entry) => entry.id === item.category)),
    stats: (items) => itemStats(items, getAccess().userId),
    draw: (shown, emptyText) => listEl.replaceChildren(...orEmpty(vehicles.draw(shown, bayEntry), emptyText)),
    onAdd: () => actions.openAdd("vehicle")
  });
  const actions = createItemActions({ ...context, section, onSaved: vehicles.select });

  function bayEntry(item) {
    const entry = toned(button("", null, "bay"), unitTone(item));
    entry.append(thumbnail(item.name, item.category), element("strong", "", item.name), element("span", "data-label", [item.serial, holderLabel(item)].filter(Boolean).join(" · ")));
    return entry;
  }

  function renderVehicle(item) {
    bayEl.hidden = !item;
    if (!item) return;
    const caption = item.notes && item.notes.length <= CAPTION_LENGTH ? item.notes : "";
    stageEl.replaceChildren(stage({ title: item.name, meta: caption, code: item.serial ?? "NO SERIAL", visual: thumbnail(item.name, item.category) }));
    detailEl.replaceChildren(
      element("h3", "block-heading", item.assigned_to ? "ISSUED TO" : "KEYS"),
      compose("p", "count-line", element("b", "", holderLabel(item))),
      compose("div", "", actions.readoutFor(item), item.notes !== caption && item.notes && element("p", "note-text", item.notes)),
      ...actionBar(actions.actionsFor(item))
    );
  }

  return {
    ...section,
    reveal(item) {
      section.showAll();
      vehicles.select(item.id);
    }
  };
}
