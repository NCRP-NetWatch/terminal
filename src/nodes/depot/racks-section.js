import { actionBar, kickerOf, blockHeading, cell, compose, element, fillGroups, linkButton, part, pick, rowGroup, sheetHead, slot, tableWrap } from "../../ui/dom.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { compareText, plural, titleCase } from "../../rules/format.js";
import { createPicker } from "../../ui/navigation.js";
import { DAEMON_CATEGORY, armoryGroups, groupModels, holderLabel, isDutyWeapon, modelKey, orderCode, serialLabel, stockTone } from "../../rules/armory.js";
import { createDaemonDetails } from "./daemons-section.js";
import { createItemActions } from "./item-actions.js";
import { pip, thumbnail } from "./item-fields.js";
import { createStockSection } from "./stock-section.js";
import { createTuning } from "./tuning.js";

export function createRacksSection(context) {
  const { rootEl, getRows, data } = context;
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const unitEl = element("div", "stack");
  let sharedNotes;
  const models = createPicker({ keyOf: (model) => model.key, onPick: renderModel });
  const units = createPicker({ keyOf: (item) => item.id, onPick: renderUnit });
  const issued = context.views.find((view) => view.value === "issued");

  function openIssued(items) {
    const holders = [...Map.groupBy(items.filter(issued.match), (item) => item.assigned_to).values()]
      .sort(([a], [b]) => compareText(holderLabel(a), holderLabel(b)));
    const columns = ["Item", "Category", "Serial", "Issued Since"];
    const wrap = tableWrap(columns, element("tbody"));
    const table = wrap.querySelector("table");
    table.setAttribute("aria-label", "Armory items by agent");
    fillGroups(table, holders.map((units) => {
      const [agent] = units;
      const label = [holderLabel(agent), agent.assignee_rank].filter(Boolean).join(" · ");
      const rows = units.sort((a, b) => compareText(a.name, b.name) || compareText(a.serial, b.serial)).map((item) =>
        compose("tr", "", cell(item.name), cell(titleCase(item.category)), cell(serialLabel(item)), cell(getWorldDateLabel(item.holder_since, "—"))));
      return rowGroup({ label, count: plural(units.length, "item"), columns: columns.length }, rows);
    }), "No issued items recorded.");
    context.dialog.open({ kicker: kickerOf(rootEl), title: "Issued items by agent", blocks: [{ type: "content", content: wrap }] });
  }

  const section = createStockSection({
    ...context,
    noun: "armory items",
    stats: (items) => [...context.stats(items).map(([label, count]) => [
      label, label === issued.label ? linkButton(String(count), `View issued roster, ${plural(count, "item")}`, () => openIssued(items)) : count
    ]), tuning.stat()],
    all: { icon: "armory", label: "ALL" },
    search: "Search item, nickname, serial, or agent…",
    searchFields: (item) => [...context.searchFields(item), data.daemonById.get(item.id)?.nickname],
    draw(shown, emptyText) {
      part(rootEl, "add").textContent = section.getGroup() === DAEMON_CATEGORY.id ? "Add daemon" : "Add item";
      const racks = groupModels(getRows(), shown);
      const groups = armoryGroups(racks, data.ranks, context.text("depot.weapon-order"));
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
  const tuning = createTuning(context, section);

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

  function renderModel(model) {
    detailEl.hidden = !model;
    if (!model) return;
    sharedNotes = model.notes;
    detailEl.replaceChildren(
      sheetHead(isDutyWeapon(model.units[0]) ? "Duty weapon · All agents" : model.category, model.name, model.notes && element("p", "form-note", model.notes)),
      compose("p", "count-line", element("b", "", model.available), element("span", "", "in depot"), element("span", "data-label", `${model.units.length} on record`)),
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
      ...actionBar([...(row ? daemon.daemonActions(row) : []), ...controls.actionsFor(item), ...tuning.actionsFor(item)]),
      ...(row ? daemon.details(row) : []),
      controls.readoutFor(item),
      ...tuning.details(item),
      ...(item.notes && !sharedNotes ? [element("p", "note-text", item.notes)] : [])
    );
  }

  return {
    ...section,
    reveal(item) {
      section.showAll("all", item.category === DAEMON_CATEGORY.id ? item.category : "");
      select(item.id, item.name);
    }
  };
}
