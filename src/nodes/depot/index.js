import { createSectionSwitcher } from "../../ui/navigation.js";
import { fillDatalist, part, sectionsOf } from "../../ui/dom.js";
import { isPending } from "../../ui/requests.js";
import { rowsIf } from "../../db.js";
import { CUSTODY, DAEMON_CATEGORY, ITEM_VIEWS, categoriesOf, daemonRows, itemSearchFields, prepareItems, sectionOf, viewStats } from "../../rules/armory.js";
import { createCodex, loadCodex } from "../../rules/codex.js";
import { createCodeBook } from "../../rules/watchtower.js";
import { createEvidenceSection } from "./evidence-section.js";
import { createGarageSection } from "./garage-section.js";
import { createOrdersSection } from "./orders-section.js";
import { createPartsSection } from "./parts-section.js";
import { createRacksSection } from "./racks-section.js";
import { createRequestsSection } from "./requests-section.js";

const SECTIONS = [
  { id: "armory", icon: "armory", label: "ARMORY", capability: "armory.view" },
  { id: "garage", icon: "vehicle", label: "GARAGE", capability: "armory.view" },
  { id: "requests", icon: "requests", label: "REQUESTS", capability: ["armory.request", "armory.manage"] },
  { id: "evidence", icon: "evidence", label: "EVIDENCE", capability: "armory.view" },
  { id: "workshop", icon: "workshop", label: "WORKSHOP", capability: "armory.view" },
  { id: "parts", icon: "parts", label: "PARTS", capability: "armory.view" }
];
const EMPTY = { items: [], parts: [], orders: [], requests: [], purchases: [], ranks: [], control: false, assignees: [], daemons: [], tuning: { tunes: [], specialists: [], items: [] }, evidence: { rows: [], cases: [], agents: [], targets: [], codes: createCodeBook() }, codex: createCodex() };
const LOADING = "Loading the depot…";
const STOCK = ["items", "orders", "requests", "purchases", "assignees"];
const NEEDS = {
  armory: [...STOCK, "daemons", "tuning", "codex"],
  garage: STOCK,
  requests: ["items", "orders", "requests", "assignees"],
  evidence: ["evidence"],
  workshop: [...STOCK, "parts"],
  parts: ["parts", "purchases"]
};

export function createDepotNode({ viewEl, subNavEl, dialog, rpc, getAccess, can, sees, clearance, text, open, ensure, peer, images, pendingIn }) {
  const sections = sectionsOf(viewEl);
  const data = { ...EMPTY };
  const stocked = new Set();
  const latest = new Map();
  const suggestions = { items: part(viewEl, "item-suggestions"), parts: part(viewEl, "part-suggestions") };
  const sourcesEl = part(viewEl, "evidence-sources");
  const canManage = () => can("armory.manage");
  let loadId = 0;

  function setData(next) {
    Object.assign(data, next);
    fillDatalist(sourcesEl, data.evidence.targets);
    data.daemonById = new Map(daemonRows(data.items, data.daemons).filter((row) => row.item).map((row) => [row.key, row]));
    const codexNames = data.codex.entries(DAEMON_CATEGORY.codex).filter((entry) => entry.origin !== "FORGED");
    for (const [key, listEl] of Object.entries(suggestions)) fillDatalist(listEl, [...new Set([...data[key], ...(key === "items" ? codexNames : [])].map((row) => row.name))]);
  }

  const list = (name, allowed = true) => () => rowsIf(allowed, () => rpc(name));
  const reads = {
    items: list("armory_items"),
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
    if (next.items) next.items = prepareItems(next.items, next.orders, next.requests);
    setData({ ...next, ranks: getAccess().ncfoRanks, control: can("armory.control") });
  }

  async function refresh(section = switcher.active) {
    await load(section);
    if (viewEl.hidden || section !== switcher.active) return;
    const picked = [...sections[section].querySelectorAll('[aria-pressed="true"]')].indexOf(document.activeElement);
    switcher.show(subNavEl);
    if (picked >= 0) controllers[section].focusSelected(picked);
  }

  function reveal(id, record) {
    controllers[id].reveal(record);
    open("depot", id);
    controllers[id].focusSelected();
  }

  async function intel() {
    await ensure("watchtower");
    return peer("watchtower").intel;
  }

  const contextFor = (id) => ({
    rootEl: sections[id],
    dialog,
    images,
    can,
    data,
    rpc,
    text,
    refresh: () => refresh(),
    canManage,
    canTrace: () => sees("armory.manage"),
    canRequest: () => can("armory.request") && !canManage(),
    canRig: () => can("armory.rig"),
    getAccess,
    openItem: (item) => reveal(sectionOf(item.category), item),
    openOrder: (order) => reveal("workshop", order),
    openRequest: (request) => reveal("requests", request),
    openCase: async (caseId) => (await intel()).openCase(caseId),
    async openTarget(targetId) {
      const files = await intel();
      const target = files.findTargetById(targetId);
      if (!target) throw new Error("This target is no longer available.");
      files.openTarget(target);
    }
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
    pending: switcher.pending,
    show: (id) => switcher.show(subNavEl, id)
  };
}
