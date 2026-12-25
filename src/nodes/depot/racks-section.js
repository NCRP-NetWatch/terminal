import { actionBar, kickerOf, blockHeading, compose, element, linkButton, part, pick, sheetHead, slot, toned } from "../../ui/dom.js";
import { createRosterView } from "../../ui/roster.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { plural, titleCase } from "../../rules/format.js";
import { createPicker, keepRecord } from "../../ui/navigation.js";
import { ARMORY_CATEGORIES, DAEMON_CATEGORY, categoryIcon, holderLabel, isDutyWeapon, orderCode, rankGroups, serialLabel, stockModels, stockTone, typeGroups, unitLabel, unitTone } from "../../rules/armory.js";
import { createDaemonDetails } from "../../ui/daemons.js";
import { freeFor, heldBy, openAgentIssueForm, openReturnForm } from "./issue-form.js";
import { agentNode, factsOf } from "../../ui/projected.js";
import { projectedPage } from "../../ui/projection.js";
import { createItemActions } from "./item-actions.js";
import { pip, thumbnail } from "./item-fields.js";
import { createModelActions } from "./models.js";
import { createStockSection } from "../../ui/stock-section.js";
import { createTuning } from "./tuning.js";

export function createRacksSection(context) {
  const { rootEl, getRows, data, images, personnel } = context;
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const unitEl = element("div", "stack");
  const models = createPicker({ keyOf: (model) => model.id, nameOf: (model) => model.label, onPick: renderModel });
  const units = createPicker({ keyOf: (item) => item.id, nameOf: serialLabel, onPick: renderUnit });
  const issued = context.views.find((view) => view.value === "issued");

  const spread = projectedPage({ key: "armory", label: "Armory distribution", bodyEl: listEl.parentElement, actionsEl: part(rootEl, "add").parentElement, render: () => section.render() });

  function spreadOf(shown, emptyText) {
    const rows = stockModels(data.models, getRows(), shown);
    const holders = [...Map.groupBy(shown.filter((item) => item.assigned_to), (item) => item.assigned_to)].toSorted(([, a], [, b]) => b.length - a.length);
    return {
      layout: "columns",
      emptyText,
      columns: [
        { id: "types", label: "Category", nodes: ARMORY_CATEGORIES.filter(({ id }) => rows.some((model) => model.category === id)).map(({ id, label }) => ({ id: `type-${id}`, glyph: "program", icon: categoryIcon(id), name: titleCase(label), detail: plural(shown.filter((item) => item.category === id).length, "item"), size: "lead" })) },
        { id: "models", label: "Item", nodes: rankGroups(rows, data.ranks, data.codes).flatMap((group) => group.rows).map((model) => ({
          id: `model-${model.id}`, glyph: "item", name: model.name, code: model.type_label, detail: `${model.available} of ${model.units.length} in depot`, tone: stockTone(model), picture: images.portraitOf("model", model.id)?.id, visual: () => thumbnail(images, model), text: model.notes,
          facts: factsOf([["Maker", model.maker], ["Work orders", model.units.flatMap((item) => item.orders.map(orderCode)).join(", ")]]),
          open: () => context.openModel(model), openLabel: "Open item"
        })) },
        { id: "holders", label: "Held by", nodes: holders.map(([id, units]) => agentNode({ user_id: id, agent_name: units[0].assignee_name }, { detail: [plural(units.length, "item"), units[0].assignee_rank].filter(Boolean).join(" · "), open: personnel.canOpen(id) ? () => void personnel.open(id) : undefined })) }
      ],
      links: rows.flatMap((model) => [
        { from: `type-${model.category}`, to: `model-${model.id}`, kind: "command", words: ["Items", "Category"] },
        ...[...Map.groupBy(model.shown.filter((item) => item.assigned_to), (item) => item.assigned_to)].map(([id, units]) => ({ from: `model-${model.id}`, to: `agent-${id}`, kind: "assigned", words: ["Issued to", "Items held"], note: units.map(serialLabel).join(", ") }))
      ]),
      names: { program: "Category", item: "Item", command: "Category", assigned: "Issued" },
      note: "Items without a line to an agent are all in the depot."
    };
  }

  function issuedEntry(item) {
    const entry = toned(pick(item.name, `${unitLabel(item)}\nSince ${getWorldDateLabel(item.holder_since, "—")}`, thumbnail(images, item.model)), unitTone(item));
    entry.addEventListener("click", () => {
      context.dialog.close();
      context.openItem(item);
    });
    return entry;
  }

  const openIssued = (items) => context.dialog.openWhen({ kicker: kickerOf(rootEl), title: "Issued items by agent" }, context.rpc("roster").catch(() => []), (roster) => {
    const people = new Map(roster.map((person) => [person.user_id, person]));
    const rows = [...Map.groupBy(items.filter(issued.match), (item) => item.assigned_to)].map(([id, units]) => ({
      ...(people.get(id) ?? { user_id: id, agent_name: holderLabel(units[0]), rank: units[0].assignee_rank }),
      units: typeGroups(units, data.codes, (item) => item.model).flatMap((group) => group.rows)
    }));
    const view = createRosterView({ label: "Issued items by agent", rows, search: "Search agent, rank, item, or serial…", emptyText: "No issued items recorded.", onOpen: (person) => void personnel.open(person.user_id), canOpen: (person) => personnel.canOpen(person.user_id), searchFields: (person) => [person.agent_name, person.rank, ...person.units.flatMap((item) => [item.name, item.serial])], columns: ["agent", "rank",
      { key: "items", label: "Issued items", className: "roster-wrap roster-items", sort: (a, b) => b.units.length - a.units.length, cell: (person) => compose("td", "", compose("div", "pick-list", ...person.units.map(issuedEntry))) }] });
    return { blocks: [{ type: "content", content: view.el }] };
  });

  const section = createStockSection({
    ...context,
    noun: "armory items",
    stats: (items) => [...context.stats(items).map(([label, count]) => [
      label, label === issued.label ? linkButton(String(count), `View issued roster, ${plural(count, "item")}`, () => void openIssued(items)) : count
    ]), modelActions.stat(), tuning.stat()],
    all: { icon: "armory", label: "ALL" },
    searchFields: (item) => [...context.searchFields(item), data.daemonById.get(item.id)?.nickname],
    draw(shown, emptyText) {
      part(rootEl, "add").textContent = section.getGroup() === DAEMON_CATEGORY.id ? "Add daemon" : "Add item";
      models.drawList(listEl, { groups: rankGroups(stockModels(data.models, getRows(), shown), data.ranks, data.codes), entry: modelSlot, emptyText });
      spread.show(() => spreadOf(shown, emptyText));
    },
    onAdd: () => section.getGroup() === DAEMON_CATEGORY.id ? daemonActions.openAdd("daemon") : actions.openAdd("item")
  });
  const select = (id, modelId) => {
    models.select(modelId);
    units.select(id);
  };
  const actions = createItemActions({ ...context, groups: context.groups.filter((group) => group !== DAEMON_CATEGORY), section, onSaved: select });
  const daemonActions = createItemActions({ ...context, groups: [DAEMON_CATEGORY], section, onSaved: select });
  const daemon = createDaemonDetails(context, section, units.select);
  const tuning = createTuning(context, section);
  const modelActions = createModelActions(context, section);

  function agentActions(id, saved) {
    if (!context.canManage()) return [];
    const person = data.assignees.find((entry) => entry.user_id === id);
    const form = { section, data, rpc: context.rpc, saved: (message) => { context.dialog.close(); saved(message); } };
    return [
      person && freeFor(data, person).length > 0 && ["Issue items", () => openAgentIssueForm({ ...form, person })],
      heldBy(data, id).length > 0 && ["Return items", () => openReturnForm({ ...form, holder: id })]
    ];
  }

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
    if (units.record()) models.select(item.model_id);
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

  function record() {
    if (spread.on) return null;
    const model = models.record();
    const unit = model && units.record();
    return unit ? { key: `${model.key}-${unit.key}`, label: `${model.label} ${unit.label}` } : model;
  }

  function reveal(key) {
    const [, model, unit = null] = /^([^-]*)-?(.+)?$/.exec(key ?? "");
    spread.at(key);
    if (key !== null) section.showAll();
    select(unit, model || null);
  }

  keepRecord(rootEl, { record, select: reveal, focus: () => (units.record() ? units : models).focus() });
  return { ...section, agentActions, reset() { spread.reset(); section.reset(); } };
}
