import { createSectionSwitcher } from "../../ui/navigation.js";
import { fillDatalist, part, sectionsOf } from "../../ui/dom.js";
import { isPending } from "../../ui/requests.js";
import { rowsIf } from "../../db.js";
import { CUSTODY, ITEM_VIEWS, categoriesOf, categoryName, daemonRows, evidenceCode, isOpen, itemSearchFields, orderCode, orderTitle, prepareItems, sectionOf, typeLabel, unitLabel, viewStats } from "../../rules/armory.js";
import { personOptions, titleCase } from "../../rules/format.js";
import { createCodex, loadCodex } from "../../rules/codex.js";
import { createCodeBook } from "../../rules/watchtower.js";
import { createEvidenceSection } from "./evidence-section.js";
import { heldBy } from "./issue-form.js";
import { createGarageSection } from "./garage-section.js";
import { createOrdersSection } from "./orders-section.js";
import { createPartsSection } from "./parts-section.js";
import { createRacksSection } from "./racks-section.js";
import { createRequestsSection } from "./requests-section.js";

const SECTIONS = [
  { id: "armory", icon: "armory", label: "ARMORY", capability: "armory.view", starts: [["Add item", "armory.manage", "add"]] },
  { id: "garage", icon: "vehicle", label: "GARAGE", capability: "armory.view" },
  { id: "requests", icon: "requests", label: "REQUESTS", capability: ["armory.request", "armory.manage"] },
  { id: "evidence", icon: "evidence", label: "EVIDENCE", capability: "armory.view", starts: [["Submit evidence", "armory.view", "add"]] },
  { id: "workshop", icon: "workshop", label: "WORKSHOP", capability: "armory.view", starts: [["Open work order", "armory.manage", "add"]] },
  { id: "parts", icon: "parts", label: "PARTS", capability: "armory.view", starts: [["Receive parts", "armory.manage", "add"]] }
];
const CODE_COLUMNS = "category, code, label, tone, sort_order, retired_at";
const EMPTY = { items: [], models: [], codes: createCodeBook(), parts: [], orders: [], requests: [], purchases: [], ranks: [], control: false, assignees: [], daemons: [], tuning: { tunes: [], specialists: [], items: [] }, evidence: { rows: [], cases: [], agents: [], targets: [], codes: createCodeBook() }, codex: createCodex() };
const LOADING = "Loading the depot…";
const STOCK = ["items", "models", "codes", "pictures", "orders", "requests", "purchases", "assignees"];
const NEEDS = {
  armory: [...STOCK, "daemons", "tuning", "codex"],
  garage: STOCK,
  requests: ["items", "models", "codes", "pictures", "orders", "requests", "assignees"],
  evidence: ["evidence"],
  workshop: [...STOCK, "parts", "codex"],
  parts: ["parts", "pictures", "purchases"]
};

export function createDepotNode({ viewEl, dialog, rpc, readRows, getAccess, can, sees, clearance, text, open, openRecord, openCase, openTarget, images, peer, ensure, pendingIn, personnel }) {
  const sections = sectionsOf(viewEl);
  const data = { ...EMPTY };
  const stocked = new Set();
  const latest = new Map();
  const suggestions = { makers: part(viewEl, "maker-suggestions"), parts: part(viewEl, "part-suggestions") };
  const sourcesEl = part(viewEl, "evidence-sources");
  const canManage = () => can("armory.manage");
  let loadId = 0;

  function setData(next) {
    Object.assign(data, next);
    fillDatalist(sourcesEl, data.evidence.targets);
    data.daemonById = new Map(daemonRows(data.items, data.daemons).filter((row) => row.item).map((row) => [row.key, row]));
    fillDatalist(suggestions.makers, [...new Set(data.models.map(({ maker }) => maker).filter(Boolean))].sort());
    fillDatalist(suggestions.parts, data.parts.map((row) => row.name));
  }

  const list = (name, allowed = true) => () => rowsIf(allowed, () => rpc(name));
  const reads = {
    items: list("armory_items"),
    models: list("armory_models"),
    codes: async () => createCodeBook(await readRows("terminal_codes", CODE_COLUMNS)),
    pictures: () => images.load().catch(console.error),
    parts: list("armory_parts"),
    orders: list("armory_orders"),
    requests: () => list("armory_requests", sees("armory.manage") || can("armory.request"))(),
    purchases: () => list("armory_purchases", canManage() || can("budget.view"))(),
    assignees: () => list("armory_assignees", canManage())(),
    daemons: list("armory_daemons"),
    tuning: () => rpc("armory_tuning"),
    codex: () => loadCodex(rpc, can("codex.view")),
    evidence: async () => {
      const [evidence] = await Promise.all([rpc("depot_evidence_records"), images.load().catch(console.error)]);
      return { ...evidence, codes: createCodeBook(evidence.codes) };
    }
  };

  async function load(section) {
    const id = ++loadId;
    const names = NEEDS[section] ?? [];
    for (const name of names) latest.set(name, id);
    const loaded = await Promise.all(names.map(async (name) => [name, await reads[name]()]));
    const next = Object.fromEntries(loaded.filter(([name]) => latest.get(name) === id));
    if (!Object.keys(next).length) return;
    stocked.add(section);
    if (next.models) next.models = next.models.map((model) => ({ ...model, type_label: typeLabel(next.codes ?? data.codes, model) }));
    if (next.items) {
      const models = new Map((next.models ?? data.models).map((model) => [model.id, model]));
      next.items = prepareItems(next.items, next.orders, next.requests).map((item) => ({ ...item, model: models.get(item.model_id) ?? { ...item, id: item.model_id } }));
    }
    setData({ ...next, ranks: getAccess().ncfoRanks, control: can("armory.control") });
  }

  async function refresh(section = switcher.active) {
    await load(section);
    if (section === "evidence") peer("watchtower").intel.refreshCases();
    if (viewEl.hidden || section !== switcher.active) return;
    const picked = [...sections[section].querySelectorAll('[aria-pressed="true"]')].indexOf(document.activeElement);
    switcher.show();
    if (picked >= 0) controllers[section].focusSelected(picked);
  }

  const ordersOf = (id) => data.orders.filter((order) => isOpen(order) && order.assigned_to === id);
  const reveal = (id, record) => openRecord(id === "armory" ? `${record.model_id}-${record.id}` : record.id, "depot", id);

  const contextFor = (id) => ({
    rootEl: sections[id],
    dialog,
    images,
    can,
    data,
    rpc,
    text,
    refresh: () => refresh(id),
    canManage,
    canTrace: () => sees("armory.manage"),
    canRequest: () => can("armory.request") && !canManage(),
    canRig: () => can("armory.rig"),
    getAccess,
    openItem: (item) => reveal(sectionOf(item.category), item),
    openOrder: (order) => reveal("workshop", order),
    openRequest: (request) => reveal("requests", request),
    openCase,
    openTarget,
    personnel
  });
  const itemContext = (id, groups) => ({
    ...contextFor(id),
    groups,
    views: ITEM_VIEWS,
    searchFields: itemSearchFields,
    getRows: () => data.items.filter((item) => groups.some((entry) => entry.id === item.category)),
    stats: (items) => viewStats(ITEM_VIEWS.slice(0, -1), items, getAccess().userId)
  });
  const controllers = {
    armory: createRacksSection(itemContext("armory", categoriesOf("armory"))),
    garage: createGarageSection(itemContext("garage", categoriesOf("garage"))),
    parts: createPartsSection(contextFor("parts")),
    requests: createRequestsSection(contextFor("requests")),
    evidence: createEvidenceSection(contextFor("evidence")),
    workshop: createOrdersSection(contextFor("workshop"))
  };
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can: sees, clearance,
    pendingIn: () => pendingIn("depot"),
    getCount: (id) => !canManage() || data[id] === EMPTY[id] ? undefined : id === "requests" ? data.requests.filter(isPending).length : id === "evidence" ? data.evidence.rows.filter(({ status }) => status === CUSTODY.SUBMITTED).length : undefined,
    onShow(id) {
      data.notice = stocked.has(id) ? "" : LOADING;
      controllers[id]?.render();
    }
  });

  return {
    assignments: (id, saved) => sees("armory.view") ? [{
      heading: "ISSUED EQUIPMENT",
      actions: controllers.armory.agentActions(id, saved),
      notes: heldBy(data, id).map((item) => ({ title: item.name, meta: [categoryName(item.category), unitLabel(item)].filter(Boolean).join(" · "), onOpen: () => reveal(sectionOf(item.category), item), openLabel: `Open ${item.name}` }))
    }, {
      heading: "OPEN WORK ORDERS",
      notes: ordersOf(id).map((order) => ({ title: `${orderCode(order)} · ${orderTitle(order)}`, meta: titleCase(order.kind), onOpen: () => reveal("workshop", order), openLabel: `Open ${orderCode(order)}` })),
      open: canManage() ? ordersOf(id).map((order) => ({ type: "orders", id: order.id, title: `${orderCode(order)} · ${orderTitle(order)}`, holder: id, options: personOptions(data.assignees) })) : []
    }, {
      heading: "EVIDENCE HELD",
      notes: data.evidence.rows.filter((row) => row.holder === id).map((row) => ({ title: `${evidenceCode(row)} · ${row.title}`, meta: data.evidence.codes.label("evidence_status", row.status), onOpen: () => reveal("evidence", row), openLabel: `Open ${evidenceCode(row)}` }))
    }] : [],
    evidenceAction: (preset) => can("armory.view") && !can("oversight") ? [["Submit evidence", () => void ensure("depot", "evidence").then(() => controllers.evidence.submit(preset)).catch(console.error)]] : [],
    connect: () => peer("watchtower").intel.extend("case", {
      prepare: () => sees("armory.view") && ensure("depot", "evidence"),
      tabs: (item) => sees("armory.view") ? [controllers.evidence.caseTab(item, stocked.has("evidence"), (row) => reveal("evidence", row))] : []
    }),
    get section() { return switcher.active; },
    load: refresh,
    reset() {
      stocked.clear();
      latest.clear();
      setData(EMPTY);
      for (const controller of Object.values(controllers)) controller.reset();
      switcher.reset();
    },
    openEntry(id) {
      const order = data.orders.find((entry) => entry.id === id);
      const item = data.items.find((entry) => entry.id === id);
      const target = order ? ["workshop", order] : item && [sectionOf(item.category), item];
      if (!target) return false;
      reveal(...target);
      return true;
    },
    nav: switcher,
    finds: [
      { label: "Items", capability: "armory.view", section: "armory", list: () => data.items.map((item) => ({ title: item.name, code: categoryName(item.category), detail: unitLabel(item), words: itemSearchFields(item), open: () => reveal(sectionOf(item.category), item) })) },
      { label: "Work orders", capability: "armory.view", section: "armory", list: () => data.orders.map((order) => ({ title: orderTitle(order), code: orderCode(order), detail: [titleCase(order.status), order.assignee_name].filter(Boolean).join(" · "), open: () => reveal("workshop", order) })) },
      { label: "Evidence", capability: "armory.view", section: "evidence", list: () => data.evidence.rows.map((row) => ({ title: row.title, code: evidenceCode(row), detail: [data.evidence.codes.label("evidence_kind", row.kind), data.evidence.codes.label("evidence_status", row.status)].filter(Boolean).join(" · "), words: [row.source], open: () => reveal("evidence", row) })) }
    ]
  };
}
