import { actionBar, button, compose, element, part, stage, toned } from "../../ui/dom.js";
import { createPicker, keepRecord } from "../../ui/navigation.js";
import { holderLabel, typeGroups, unitTone } from "../../rules/armory.js";
import { createItemActions } from "./item-actions.js";
import { thumbnail } from "./item-fields.js";
import { createModelActions } from "./models.js";
import { createStockSection } from "../../ui/stock-section.js";

export function createGarageSection(context) {
  const { rootEl, data, images } = context;
  const bayEl = part(rootEl, "bay");
  const listEl = part(rootEl, "list");
  const stageEl = part(rootEl, "stage");
  const detailEl = part(rootEl, "detail");
  const vehicles = createPicker({ keyOf: (item) => item.id, nameOf: (item) => item.name, onPick: renderVehicle });

  const section = createStockSection({
    ...context,
    noun: "vehicles",
    stats: (items) => [...context.stats(items), modelActions.stat()],
    draw: (shown, emptyText) => vehicles.drawList(listEl, { groups: typeGroups(shown, data.codes, (item) => item.model), entry: bayEntry, emptyText }),
    onAdd: () => actions.openAdd("vehicle")
  });
  const actions = createItemActions({ ...context, section, onSaved: vehicles.select });
  const modelActions = createModelActions(context, section);

  function bayEntry(item) {
    const entry = toned(button("", null, "bay"), unitTone(item));
    entry.append(thumbnail(images, item.model), element("strong", "", item.name), element("span", "data-label", [item.serial, holderLabel(item)].filter(Boolean).join(" · ")));
    return entry;
  }

  function renderVehicle(item) {
    bayEl.hidden = !item;
    if (!item) return;
    stageEl.replaceChildren(stage({ title: item.name, meta: item.model.type_label, code: item.serial ?? "NO SERIAL", visual: thumbnail(images, item.model, true) }));
    detailEl.replaceChildren(
      element("h3", "block-heading", item.assigned_to ? "ISSUED TO" : "KEYS"),
      compose("p", "count-line", element("b", "", context.personnel.link(item.assigned_to, item.assignee_name, holderLabel(item)))),
      compose("div", "", actions.readoutFor(item), item.model.notes && element("p", "form-note", item.model.notes), item.notes && element("p", "note-text", item.notes)),
      ...actionBar([...actions.actionsFor(item), ...modelActions.actionsFor(item.model)])
    );
  }

  keepRecord(rootEl, vehicles, (id) => {
    section.showAll();
    vehicles.select(id);
  });
  return section;
}
