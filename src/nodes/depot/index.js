import { createSectionSwitcher } from "../../ui/navigation.js";
import { fillDatalist, part, sectionsOf } from "../../ui/dom.js";
import { isPending } from "../../ui/requests.js";
import { ARMORY_CATEGORIES, ITEM_VIEWS, isVehicle, itemSearchFields, itemStats, prepareItems } from "../../rules/armory.js";
import { createGarageSection } from "./garage-section.js";
import { createLogSection } from "./log-section.js";
import { createOrdersSection } from "./orders-section.js";
import { createPartsSection } from "./parts-section.js";
import { createRacksSection } from "./racks-section.js";
import { createRequestsSection } from "./requests-section.js";

const SECTIONS = [
  { id: "armory", icon: "armory", label: "ARMORY", capability: "armory.view", stat: "In depot" },
  { id: "depot-log", icon: "depot-log", label: "DEPOT LOG", capability: "armory.manage" },
  { id: "garage", icon: "vehicle", label: "GARAGE", capability: "armory.view", stat: "In depot" },
  { id: "parts", icon: "parts", label: "PARTS", capability: "armory.view", stat: "In stock" },
  { id: "requests", icon: "requests", label: "REQUESTS", capability: ["armory.request", "armory.manage"], stat: "Pending" },
  { id: "workshop", icon: "workshop", label: "WORKSHOP", capability: "armory.view", stat: "Open" }
];
const INTROS = {
  armory: {
    manage: "One slot per model, one mark per physical item. Issuing, returning, reassigning, and removing need a reason; every change is recorded in the depot log.",
    view: "Armor, equipment, and weapons on record and who holds them. NCFO personnel can request an item or its repair; DEPOT flag holders review requests and issue items."
  },
  garage: {
    manage: "One entry per vehicle. Issuing, returning, reassigning, and removing need a reason; every change is recorded in the depot log.",
    view: "Vehicles on record and who holds them. NCFO personnel can request a vehicle or its repair; DEPOT flag holders review requests and issue vehicles."
  },
  parts: {
    manage: "Receiving a part already on record adds to its stock. Receiving needs a source, and using, removing, or recounting needs a reason. Choose a part to see its history.",
    view: "Components, scrap, and vehicle segments in stock and on open work orders. DEPOT flag holders receive and use stock."
  },
  requests: {
    manage: "Requests from agents without the DEPOT flag. Approving one issues the item or opens its work order; issuing the item or opening a repair order from its record approves the request too.",
    view: "Your requests for items and repairs. Send one from an item's record in Armory or Garage; DEPOT flag holders review it here."
  },
  workshop: {
    manage: "Open an order to build, modify, or repair one or more units of a model, then add its parts from stock. A completed build is added to Armory or Garage.",
    view: "Work orders to build, modify, or repair items and vehicles. DEPOT flag holders open and close orders."
  }
};
const EMPTY = { items: [], parts: [], orders: [], requests: [], purchases: [], ranks: [], control: false, assignees: [], log: [], notice: "Loading the depot…" };

export function createDepotNode({ viewEl, subNavEl, dialog, rpc, getAccess, can }) {
  const sections = sectionsOf(viewEl);
  const data = { ...EMPTY };
  const suggestions = { items: part(viewEl, "item-suggestions"), parts: part(viewEl, "part-suggestions") };
  const canManage = () => can("armory.manage");
  let loadId = 0;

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
    setData({ items: prepareItems(items, orders, requests), parts, orders, requests, purchases, ranks: getAccess().ncfoRanks, control: can("armory.control"), assignees, log, notice: "" });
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
    intros: INTROS[id],
    dialog,
    data,
    rpc,
    refresh,
    canManage,
    canRequest: () => can("armory.request") && !canManage(),
    getAccess,
    openItem: (item) => reveal(isVehicle(item.category) ? "garage" : "armory", item),
    openOrder: (order) => reveal("workshop", order),
    openRequest: (request) => reveal("requests", request)
  });
  const itemContext = (id, groups) => ({
    ...contextFor(id),
    groups,
    views: ITEM_VIEWS,
    searchFields: itemSearchFields,
    getRows: () => data.items.filter((item) => groups.some((entry) => entry.id === item.category)),
    stats: (items) => itemStats(items, getAccess().userId)
  });
  const controllers = {
    armory: createRacksSection(itemContext("armory", ARMORY_CATEGORIES.filter((entry) => !isVehicle(entry.id)))),
    "depot-log": createLogSection(contextFor("depot-log")),
    garage: createGarageSection(itemContext("garage", ARMORY_CATEGORIES.filter((entry) => isVehicle(entry.id)))),
    parts: createPartsSection(contextFor("parts")),
    requests: createRequestsSection(contextFor("requests")),
    workshop: createOrdersSection(contextFor("workshop"))
  };
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can,
    getCount: (id) => id === "requests" && canManage() ? data.requests.filter(isPending).length : 0,
    getStats: (id) => controllers[id].stats(),
    onShow: (id) => controllers[id]?.render()
  });

  return {
    load: refresh,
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
    floors: switcher.floors,
    show: (id) => switcher.show(subNavEl, id)
  };
}
