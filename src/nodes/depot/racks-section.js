import { actionBar, blockHeading, compose, element, part, pick, sheetHead, slot } from "../../ui/dom.js";
import { createPicker } from "../../ui/navigation.js";
import { DAEMON_CATEGORY, groupModels, holderLabel, modelKey, orderCode, rankGroups, serialLabel, stockTone } from "../../rules/armory.js";
import { createDaemonDetails } from "./daemons-section.js";
import { createItemActions } from "./item-actions.js";
import { pip, thumbnail } from "./item-fields.js";
import { createStockSection } from "./stock-section.js";

export function createRacksSection(context) {
  const { rootEl, getRows, data } = context;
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
    search: "Search item, nickname, serial, or agent…",
    searchFields: (item) => [...context.searchFields(item), data.daemonById.get(item.id)?.nickname],
    draw(shown, emptyText) {
      part(rootEl, "add").textContent = section.getGroup() === DAEMON_CATEGORY.id ? "Add daemon" : "Add item";
      const racks = groupModels(getRows(), shown);
      const groups = rankGroups(racks, context.data.ranks, (model) => model.units[0]);
      models.drawList(listEl, { groups, entry: modelSlot, emptyText });
    },
    onAdd: () => section.getGroup() === DAEMON_CATEGORY.id ? daemonActions.openAdd("daemon") : actions.openAdd("item")
  });
  const select = (id, name) => {
    models.select(modelKey(name));
    units.select(id);
  };
  const actions = createItemActions({ ...context, groups: context.groups.filter((group) => group !== DAEMON_CATEGORY), section, onSaved: select });
  const daemonActions = createItemActions({ ...context, groups: [DAEMON_CATEGORY], section, onSaved: select });
  const daemon = createDaemonDetails(context, section, units.select);

  const modelSlot = (model) => slot({
    title: model.name,
    label: `${model.name}, ${model.available} of ${model.units.length} in depot`,
    tone: stockTone(model),
    visual: thumbnail(model.name, model.category),
    detail: compose("span", "pips", ...model.units.map(pip)),
    count: model.available,
    total: ` of ${model.units.length} in depot`
  });

  const unitEntry = (item) => pick(serialLabel(item), [data.daemonById.get(item.id)?.nickname, holderLabel(item), ...item.orders.map(orderCode)].filter(Boolean).join(" · "), pip(item));

  function dutyControls(model) {
    if (model.category !== "WEAPON" || !context.canManage() || !data.control) return [];
    const item = model.units[0];
    const mark = !item.duty_weapon;
    const label = mark ? "Mark as duty weapon" : "Unmark duty weapon";
    return actionBar([[label, () => section.openChange(model.name, {
      submitLabel: label,
      reasonLabel: null,
      note: mark
        ? "All serials of this model will move to Duty Weapons. This clears any rank limit so every agent can request or receive it."
        : "All serials will move to No Rank Restriction. To restrict this model again, set a rank limit in Edit.",
      run: () => context.rpc("armory_set_duty", { p_item_id: item.id, p_duty: mark }),
      done: () => mark ? `${model.name} is now a duty weapon.` : `${model.name} is now unrestricted.`
    })]]);
  }

  function renderModel(model) {
    detailEl.hidden = !model;
    if (!model) return;
    sharedNotes = model.notes;
    detailEl.replaceChildren(
      sheetHead(model.units[0].duty_weapon ? "Duty weapon · All agents" : model.category, model.name, model.notes && element("p", "form-note", model.notes)),
      compose("p", "count-line", element("b", "", model.available), element("span", "", "in depot"), element("span", "data-label", `${model.units.length} on record`)),
      ...dutyControls(model),
      blockHeading(model.shown.length === model.units.length ? "Serials" : `Matching serials (${model.shown.length})`),
      compose("div", "pick-list", ...units.draw(model.shown, unitEntry)),
      unitEl
    );
  }

  function renderUnit(item) {
    if (!item) return;
    const row = data.daemonById.get(item.id);
    const controls = row ? daemonActions : actions;
    unitEl.replaceChildren(
      ...actionBar([...(row ? daemon.daemonActions(row) : []), ...controls.actionsFor(item)]),
      ...(row ? daemon.details(row) : []),
      controls.readoutFor(item),
      ...(item.notes && !sharedNotes ? [element("p", "note-text", item.notes)] : [])
    );
  }

  return {
    ...section,
    showDaemons: () => section.showAll("all", DAEMON_CATEGORY.id),
    reveal(item) {
      section.showAll("all", item.category === DAEMON_CATEGORY.id ? item.category : "");
      select(item.id, item.name);
    }
  };
}
