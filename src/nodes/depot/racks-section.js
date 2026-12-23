import { actionBar, kickerOf, blockHeading, compose, element, linkButton, part, pick, sheetHead, slot } from "../../ui/dom.js";
import { createRosterView } from "../../ui/roster.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { compareText, plural, titleCase } from "../../rules/format.js";
import { createPicker } from "../../ui/navigation.js";
import { setOptions } from "../../ui/fields.js";
import { DAEMON_CATEGORY, holderLabel, isDutyWeapon, orderCode, rankGroups, serialLabel, stockModels, stockTone, typeGroups } from "../../rules/armory.js";
import { createDaemonDetails } from "../../ui/daemons.js";
import { createItemActions } from "./item-actions.js";
import { pip, thumbnail } from "./item-fields.js";
import { createModelActions } from "./models.js";
import { createStockSection } from "../../ui/stock-section.js";
import { createTuning } from "./tuning.js";

const GROUPINGS = [{ value: "type", label: "Type" }, { value: "rank", label: "Rank limit" }];

export function createRacksSection(context) {
  const { rootEl, getRows, data, images } = context;
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const unitEl = element("div", "stack");
  const groupingEl = part(rootEl, "grouping");
  const models = createPicker({ keyOf: (model) => model.id, onPick: renderModel });
  const units = createPicker({ keyOf: (item) => item.id, onPick: renderUnit });
  const issued = context.views.find((view) => view.value === "issued");

  async function openIssued(items) {
    const people = new Map((await context.rpc("roster").catch(() => [])).map((person) => [person.user_id, person]));
    const rows = [...Map.groupBy(items.filter(issued.match), (item) => item.assigned_to)].map(([id, units]) => ({
      ...(people.get(id) ?? { user_id: id, agent_name: holderLabel(units[0]), rank: units[0].assignee_rank }),
      units: units.sort((a, b) => compareText(a.name, b.name) || compareText(a.serial, b.serial))
    }));
    const view = createRosterView({ label: "Issued items by agent", rows, search: "Search agent, rank, item, or serial…", emptyText: "No issued items recorded.", searchFields: (person) => [person.agent_name, person.rank, ...person.units.flatMap((item) => [item.name, item.serial])], columns: ["agent", "rank",
      { key: "items", label: "Issued items", className: "roster-wrap roster-items", sort: (a, b) => b.units.length - a.units.length, cell: (person) => compose("td", "", ...person.units.map((item) => element("small", "", `${item.name} · ${serialLabel(item)} · ${titleCase(item.category)} · since ${getWorldDateLabel(item.holder_since, "—")}`))) }] });
    context.dialog.open({ kicker: kickerOf(rootEl), title: "Issued items by agent", blocks: [{ type: "content", content: view.el }] });
  }

  const section = createStockSection({
    ...context,
    noun: "armory items",
    stats: (items) => [...context.stats(items).map(([label, count]) => [
      label, label === issued.label ? linkButton(String(count), `View issued roster, ${plural(count, "item")}`, () => void openIssued(items)) : count
    ]), modelActions.stat(), tuning.stat()],
    all: { icon: "armory", label: "ALL" },
    search: "Search item, nickname, serial, or agent…",
    searchFields: (item) => [...context.searchFields(item), data.daemonById.get(item.id)?.nickname],
    draw(shown, emptyText) {
      part(rootEl, "add").textContent = section.getGroup() === DAEMON_CATEGORY.id ? "Add daemon" : "Add item";
      const racks = stockModels(data.models, getRows(), shown);
      const groups = groupingEl.value === "rank" ? rankGroups(racks, data.ranks, data.codes) : typeGroups(racks, data.codes);
      models.drawList(listEl, { groups, entry: modelSlot, emptyText });
    },
    onAdd: () => section.getGroup() === DAEMON_CATEGORY.id ? daemonActions.openAdd("daemon") : actions.openAdd("item")
  });
  const select = (id, modelId) => {
    models.select(modelId);
    units.select(id);
  };
  setOptions(groupingEl, GROUPINGS);
  groupingEl.addEventListener("input", section.render);
  const actions = createItemActions({ ...context, groups: context.groups.filter((group) => group !== DAEMON_CATEGORY), section, onSaved: select });
  const daemonActions = createItemActions({ ...context, groups: [DAEMON_CATEGORY], section, onSaved: select });
  const daemon = createDaemonDetails(context, section, units.select);
  const tuning = createTuning(context, section);
  const modelActions = createModelActions(context, section);

  const modelSlot = (model) => slot({
    title: model.name,
    meta: model.maker ?? "",
    label: `${model.label}, ${model.available} of ${model.units.length} in depot`,
    tone: stockTone(model),
    visual: thumbnail(images, model),
    detail: compose("span", "pips", ...model.units.map(pip)),
    count: model.available,
    total: ` of ${model.units.length} in depot`
  });

  const unitEntry = (item) => pick(serialLabel(item), [data.daemonById.get(item.id)?.nickname, holderLabel(item), ...item.orders.map(orderCode)].filter(Boolean).join(" · "), pip(item));

  function renderModel(model) {
    detailEl.hidden = !model;
    if (!model) return;
    detailEl.replaceChildren(
      sheetHead([model.type_label, isDutyWeapon(model) && "Duty weapon"].filter(Boolean).join(" · "), model.label, model.notes && element("p", "form-note", model.notes)),
      compose("p", "count-line", element("b", "", model.available), element("span", "", "in depot"), element("span", "data-label", `${model.units.length} on record`)),
      ...actionBar(modelActions.actionsFor(model)),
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
      ...(item.notes ? [element("p", "note-text", item.notes)] : [])
    );
  }

  return {
    ...section,
    reveal(item) {
      section.showAll("all", item.category === DAEMON_CATEGORY.id ? item.category : "");
      select(item.id, item.model_id);
    }
  };
}
