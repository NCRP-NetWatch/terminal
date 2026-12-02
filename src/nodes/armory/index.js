import { createSectionSwitcher } from "../../ui/navigation.js";
import { fillDatalist, part, sectionsOf } from "../../ui/dom.js";
import { unwrap } from "../../db.js";
import { ARMORY_CATEGORIES, isPending, prepareItems } from "../../rules/armory.js";
import { createGarageSection } from "./garage-section.js";
import { createLogSection } from "./log-section.js";
import { createOrdersSection } from "./orders-section.js";
import { createPartsSection } from "./parts-section.js";
import { createRacksSection } from "./racks-section.js";
import { createRequestsSection } from "./requests-section.js";

const SECTIONS = [
  { id: "armory", icon: "armory", label: "ARMORY", capability: "armory.view" },
  { id: "armory-log", icon: "armory-log", label: "ARMORY LOG", capability: "armory.manage" },
  { id: "parts", icon: "parts", label: "PARTS", capability: "armory.view" },
  { id: "requests", icon: "requests", label: "REQUESTS", capability: ["armory.request", "armory.manage"] },
  { id: "vehicles", icon: "vehicle", label: "VEHICLES", capability: "armory.view" },
  { id: "workshop", icon: "workshop", label: "WORKSHOP", capability: "armory.view" }
];
const INTROS = {
  armory: {
    manage: "One slot per model, one mark per physical item. Issuing, returning, reassigning, and removing need a reason; every change is recorded in the armory log.",
    view: "Armor, equipment, and weapons on record and who holds them. NCFO personnel can request an item or its repair; ARMORY flag holders review requests and issue items."
  },
  parts: {
    manage: "Receiving a part already on record adds to its stock. Receiving needs a source, and using, removing, or recounting needs a reason. Choose a part to see its history.",
    view: "Parts and scrap in stock and on open work orders. ARMORY flag holders receive and use stock."
  },
  requests: {
    manage: "Requests from agents without the ARMORY flag. Approving one issues the item or opens its work order; issuing the item or opening a repair order from its record approves the request too.",
    view: "Your requests for items and repairs. Send one from an item's record in Armory or Vehicles; ARMORY flag holders review it here."
  },
  vehicles: {
    manage: "One entry per vehicle. Issuing, returning, reassigning, and removing need a reason; every change is recorded in the armory log.",
    view: "Vehicles on record and who holds them. NCFO personnel can request a vehicle or its repair; ARMORY flag holders review requests and issue vehicles."
  },
  workshop: {
    manage: "Open an order to build, modify, or repair one or more units of a model, then add its parts from stock. A completed build is added to Armory or Vehicles.",
    view: "Work orders to build, modify, or repair items and vehicles. ARMORY flag holders open and close orders."
  }
};
const STALE_AFTER = 60_000;
const isVehicle = ({ id }) => id === "VEHICLE";
const EMPTY = { items: [], parts: [], orders: [], requests: [], purchases: [], ranks: [], assignees: [], log: [], notice: "Loading the armory…" };

export function createArmoryNode({ viewEl, subNavEl, dialog, getSupabaseClient, getAccess, can }) {
  const sections = sectionsOf(viewEl);
  const data = { ...EMPTY };
  const suggestions = { items: part(viewEl, "item-suggestions"), parts: part(viewEl, "part-suggestions") };
  const canManage = () => can("armory.manage");
  const getNotice = () => data.notice;
  const rpc = (name, args) => unwrap(getSupabaseClient().rpc(name, args));
  let loadId = 0;
  let loadedAt = 0;

  function setData(next) {
    Object.assign(data, next);
    for (const [key, listEl] of Object.entries(suggestions)) fillDatalist(listEl, [...new Set(data[key].map((row) => row.name))]);
  }

  async function load() {
    const id = ++loadId;
    const list = async (name, allowed = true) => allowed ? await rpc(name) ?? [] : [];
    const [items, parts, orders, requests, purchases, assignees, log] = await Promise.all([
      list("armory_items"),
      list("armory_parts"),
      list("armory_orders"),
      list("armory_requests", canManage() || can("armory.request")),
      list("armory_purchases", canManage() || can("budget.view")),
      list("armory_assignees", canManage()),
      list("armory_log", canManage())
    ]);
    if (id !== loadId) return;
    loadedAt = Date.now();
    setData({ items: prepareItems(items, orders, requests), parts, orders, requests, purchases, ranks: getAccess().ncfoRanks, assignees, log, notice: "" });
  }

  async function refresh() {
    await load();
    if (!viewEl.hidden) switcher.show(subNavEl);
  }

  function refreshIfStale() {
    if (!loadedAt || viewEl.hidden || Date.now() - loadedAt < STALE_AFTER) return;
    const picking = viewEl.contains(document.activeElement) && document.activeElement.matches("[aria-pressed]");
    loadedAt = Date.now();
    refresh().then(() => picking && controllers[switcher.active]?.focusSelected?.()).catch(console.error);
  }

  function reveal(id, record) {
    controllers[id].reveal(record);
    switcher.show(subNavEl, id);
    controllers[id].focusSelected();
  }

  const contextFor = (id) => ({
    rootEl: sections[id],
    intros: INTROS[id],
    dialog,
    data,
    rpc,
    refresh,
    canManage,
    canRequest: () => can("armory.request") && !canManage(),
    getAccess,
    getNotice,
    getUserId: () => getAccess().userId,
    openItem: (item) => reveal(isVehicle({ id: item.category }) ? "vehicles" : "armory", item),
    openOrder: (order) => reveal("workshop", order),
    openRequest: (request) => reveal("requests", request)
  });
  const controllers = {
    armory: createRacksSection({ ...contextFor("armory"), groups: ARMORY_CATEGORIES.filter((entry) => !isVehicle(entry)) }),
    "armory-log": createLogSection({ rootEl: sections["armory-log"], data, getNotice }),
    parts: createPartsSection(contextFor("parts")),
    requests: createRequestsSection(contextFor("requests")),
    vehicles: createGarageSection({ ...contextFor("vehicles"), groups: ARMORY_CATEGORIES.filter(isVehicle) }),
    workshop: createOrdersSection(contextFor("workshop"))
  };
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can,
    getCount: (id) => id === "requests" && canManage() ? data.requests.filter(isPending).length : 0,
    onShow: (id) => {
      controllers[id]?.render();
      refreshIfStale();
    }
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshIfStale(); });

  return {
    load,
    reset() {
      loadId += 1;
      loadedAt = 0;
      setData(EMPTY);
      for (const controller of Object.values(controllers)) controller.reset();
      switcher.reset();
    },
    showError(message) {
      data.notice = message;
      controllers[switcher.active]?.render();
    },
    show: () => switcher.show(subNavEl)
  };
}
