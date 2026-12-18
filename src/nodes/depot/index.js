import { createSectionSwitcher } from "../../ui/navigation.js";
import { fillDatalist, part, sectionsOf } from "../../ui/dom.js";
import { isPending } from "../../ui/requests.js";
import { rowsIf } from "../../db.js";
import { ITEM_VIEWS, categoriesOf, itemSearchFields, prepareItems, sectionOf, viewStats } from "../../rules/armory.js";
import { createCodex, loadCodex } from "../../rules/codex.js";
import { createDaemonsSection } from "./daemons-section.js";
import { createGarageSection } from "./garage-section.js";
import { createOrdersSection } from "./orders-section.js";
import { createPartsSection } from "./parts-section.js";
import { createRacksSection } from "./racks-section.js";
import { createRequestsSection } from "./requests-section.js";

const SECTIONS = [
  { id: "armory", icon: "armory", label: "ARMORY", capability: "armory.view" },
  { id: "garage", icon: "vehicle", label: "GARAGE", capability: "armory.view" },
  { id: "daemons", icon: "daemon", label: "DAEMONS", capability: "armory.view" },
  { id: "requests", icon: "requests", label: "REQUESTS", capability: ["armory.request", "armory.manage"] },
  { id: "workshop", icon: "workshop", label: "WORKSHOP", capability: "armory.view" },
  { id: "parts", icon: "parts", label: "PARTS", capability: "armory.view" }
];
const EMPTY = { items: [], parts: [], orders: [], requests: [], purchases: [], ranks: [], control: false, assignees: [], daemons: [], codex: createCodex(), notice: "Loading the depot…" };

export function createDepotNode({ viewEl, subNavEl, dialog, rpc, getAccess, can, clearance, text, open }) {
  const sections = sectionsOf(viewEl);
  const data = { ...EMPTY };
  const suggestions = { items: part(viewEl, "item-suggestions"), parts: part(viewEl, "part-suggestions") };
  const canManage = () => can("armory.manage");
  let loadId = 0;

  function setData(next) {
    Object.assign(data, next);
    const codexNames = categoriesOf("daemons").flatMap(({ codex }) => data.codex.entries(codex).filter((entry) => entry.origin !== "FORGED"));
    for (const [key, listEl] of Object.entries(suggestions)) fillDatalist(listEl, [...new Set([...data[key], ...(key === "items" ? codexNames : [])].map((row) => row.name))]);
  }

  async function load() {
    const id = ++loadId;
    const list = (name, allowed = true) => rowsIf(allowed, () => rpc(name));
    const [items, parts, orders, requests, purchases, assignees, daemons, codex] = await Promise.all([
      list("armory_items"),
      list("armory_parts"),
      list("armory_orders"),
      list("armory_requests", canManage() || can("armory.request")),
      list("armory_purchases", canManage() || can("budget.view")),
      list("armory_assignees", canManage()),
      list("armory_daemons"),
      loadCodex(rpc, can("codex.view"))
    ]);
    if (id !== loadId) return;
    setData({ items: prepareItems(items, orders, requests), parts, orders, requests, purchases, ranks: getAccess().ncfoRanks, control: can("armory.control"), assignees, daemons, codex, notice: "" });
  }

  async function refresh() {
    await load();
    if (viewEl.hidden) return;
    const picked = [...sections[switcher.active].querySelectorAll('[aria-pressed="true"]')].indexOf(document.activeElement);
    switcher.show(subNavEl);
    if (picked >= 0) controllers[switcher.active].focusSelected(picked);
  }

  function reveal(id, record) {
    controllers[id].reveal(record);
    switcher.show(subNavEl, id);
    controllers[id].focusSelected();
  }

  const contextFor = (id) => ({
    rootEl: sections[id],
    dialog,
    data,
    rpc,
    text,
    refresh,
    canManage,
    canRequest: () => can("armory.request") && !canManage(),
    canRig: () => can("armory.rig"),
    getAccess,
    openItem: (item) => reveal(sectionOf(item.category), item),
    openOrder: (order) => reveal("workshop", order),
    openRequest: (request) => reveal("requests", request)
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
    daemons: createDaemonsSection({ ...contextFor("daemons"), groups: categoriesOf("daemons") }),
    garage: createGarageSection(itemContext("garage", categoriesOf("garage"))),
    parts: createPartsSection(contextFor("parts")),
    requests: createRequestsSection(contextFor("requests")),
    workshop: createOrdersSection(contextFor("workshop"))
  };
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can, clearance,
    getCount: (id) => id === "requests" && canManage() ? data.requests.filter(isPending).length : 0,
    onShow: (id) => controllers[id]?.render()
  });

  return {
    load: refresh,
    async count() {
      if (!canManage()) return;
      const id = loadId;
      const requests = await rpc("armory_requests");
      if (id === loadId) data.requests = requests;
    },
    reset() {
      loadId += 1;
      setData(EMPTY);
      for (const controller of Object.values(controllers)) controller.reset();
      switcher.reset();
    },
    showError(message) {
      data.notice = message;
      controllers[switcher.active]?.render();
    },
    openEntry(id) {
      const order = data.orders.find((entry) => entry.id === id);
      const item = data.items.find((entry) => entry.id === id);
      const target = order ? ["workshop", order] : item && [sectionOf(item.category), item];
      if (!target) return false;
      controllers[target[0]].reveal(target[1]);
      open("depot", target[0]);
      controllers[target[0]].focusSelected();
      return true;
    },
    pending: switcher.pending,
    show: (id) => switcher.show(subNavEl, id)
  };
}
