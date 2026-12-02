import { compareText, foldText, textMatcher } from "./format.js";

export const ARMORY_CATEGORIES = [
  { id: "ARMOR", icon: "armor", label: "ARMOR" },
  { id: "EQUIPMENT", icon: "equipment", label: "EQUIPMENT" },
  { id: "VEHICLE", icon: "vehicle", label: "VEHICLES" },
  { id: "WEAPON", icon: "weapon", label: "WEAPONS" }
];

const ARMORY_IMAGES = {
  "archer quartz nomad ii": "./assets/armory/archer-quartz-nomad-ii.webp",
  "kang tao g-58 dian": "./assets/armory/kang-tao-g-58-dian.webp",
  "mahir supron kurtz": "./assets/armory/mahir-supron-kurtz.webp",
  "militech hercules 3ax": "./assets/armory/militech-hercules-3ax.webp",
  "militech m-76e omaha": "./assets/armory/militech-m-76e-omaha.webp",
  "militech m221 saratoga": "./assets/armory/militech-m221-saratoga.webp",
  "ndi osprey prototype": "./assets/armory/ndi-osprey-prototype.webp",
  "quadra type-66 \"javelina\"": "./assets/armory/quadra-type-66-javelina.webp",
  "raiju": "./assets/armory/raiju.webp",
  "salvaged pre-krash os": "./assets/armory/salvaged-pre-krash-os.webp",
  "tsunami kappa": "./assets/armory/tsunami-kappa.webp",
  "tsunami rasetsu": "./assets/armory/tsunami-rasetsu.webp"
};

export const armoryImageOf = (name) => ARMORY_IMAGES[String(name ?? "").trim().toLowerCase()];

export const PART_CATEGORIES = [
  { id: "PART", icon: "parts", label: "PARTS" },
  { id: "SCRAP", icon: "scrap", label: "SCRAP" }
];

export const ORDER_KINDS = [
  { id: "BUILD", icon: "build", label: "BUILD" },
  { id: "MODIFY", icon: "modify", label: "MODIFY" },
  { id: "REPAIR", icon: "repair", label: "REPAIR" }
];

const titleCase = (code) => `${code[0]}${code.slice(1).toLowerCase()}`;
const ANY = { value: "all", label: "All", match: () => true };

export const ITEM_VIEWS = [
  ANY,
  { value: "available", label: "In armory", match: (item) => !item.assigned_to },
  { value: "issued", label: "Issued", match: (item) => Boolean(item.assigned_to) },
  { value: "mine", label: "Issued to you", match: (item, userId) => item.assigned_to === userId },
  { value: "workshop", label: "On a work order", match: (item) => item.orders.length > 0 }
];

export const shortfall = ({ quantity, minimum }) => Math.max(0, minimum - quantity);

export const PART_VIEWS = [
  ANY,
  { value: "stocked", label: "In stock", match: (entry) => entry.quantity > 0 },
  { value: "empty", label: "Out of stock", match: (entry) => !entry.quantity },
  { value: "short", label: "Below minimum", match: (entry) => shortfall(entry) > 0 },
  { value: "orders", label: "On a work order", match: (entry) => entry.on_orders > 0 }
];

export const ORDER_VIEWS = [
  { value: "open", label: "Open", match: (order) => order.status === "OPEN" },
  { value: "mine", label: "Assigned to you", match: (order, userId) => order.status === "OPEN" && order.assigned_to === userId },
  { value: "completed", label: "Completed", match: (order) => order.status === "COMPLETED" },
  { value: "cancelled", label: "Cancelled", match: (order) => order.status === "CANCELLED" },
  ANY
];

export const REQUEST_VIEWS = [
  ANY,
  ...["PENDING", "APPROVED", "REJECTED", "WITHDRAWN"].map((status) => ({ value: status.toLowerCase(), label: titleCase(status), match: (request) => request.status === status }))
];

export function filterStock(rows, { group, query, searchFields }) {
  const matches = textMatcher(query);
  return rows.filter((row) => (!group || row.category === group) && matches(searchFields(row)));
}

export const unitState = (item) => item.orders.length ? "workshop" : item.assigned_to ? "issued" : "available";
export const unitTone = (item) => ({ workshop: "warning", issued: "case" })[unitState(item)];
export const modelKey = (name) => foldText(name);
export const stockTone = ({ available, units }) => available === units.length ? undefined : available ? "case" : "warning";

export function groupModels(items, shown) {
  const models = new Map();
  for (const item of items) {
    const key = modelKey(item.name);
    if (!models.has(key)) models.set(key, { key, name: item.name, category: item.category, units: [] });
    models.get(key).units.push(item);
  }
  return [...models.values()].map((model) => ({
    ...model,
    shown: model.units.filter((item) => shown.includes(item)),
    available: model.units.filter((item) => !item.assigned_to).length,
    notes: model.units.every((item) => item.notes === model.units[0].notes) ? model.units[0].notes : null
  })).filter((model) => model.shown.length);
}

export function itemStats(items, userId) {
  const issued = items.filter((item) => item.assigned_to);
  return [
    ["On record", items.length],
    ["In armory", items.length - issued.length],
    ["Issued", issued.length],
    ["Issued to you", issued.filter((item) => item.assigned_to === userId).length]
  ];
}

const isOrderEntry = ({ changes, reason }) => [changes, reason].some((text) => /^WO-\d/.test(text ?? ""));
const isPart = ({ item_category: category }) => PART_CATEGORIES.some(({ id }) => id === category);

export const LOG_VIEWS = [
  ANY,
  { value: "armory", label: "Armory", match: (entry) => !isPart(entry) && entry.item_category !== "VEHICLE" },
  { value: "parts", label: "Parts", match: isPart },
  { value: "vehicles", label: "Vehicles", match: (entry) => entry.item_category === "VEHICLE" },
  { value: "orders", label: "Work orders", match: isOrderEntry }
];

export const ACTION_TONES = { ADDED: "case", EDITED: "neutral", ISSUED: "case", RETURNED: "neutral", REASSIGNED: "warning", REMOVED: "danger", RECEIVED: "case", USED: "neutral", OPENED: "warning", COMPLETED: "case", CANCELLED: "neutral", REOPENED: "warning" };

export const describeChanges = ({ action, changes, purchase_id: purchase }) => [changes, ["ADDED", "RECEIVED", "OPENED"].includes(action) && purchase && `Purchase ID ${purchase}`].filter(Boolean);

export const toHistoryNote = (entry) => ({
  title: [entry.action, describeArmoryHolder(entry)].filter((text) => text !== "—").join(" · "),
  text: entry.reason ?? describeChanges(entry).join("; "),
  meta: entry.reason ? describeChanges(entry).join(" · ") : "",
  addedAt: entry.created_at,
  author: entry.actor_name ?? "Unknown agent",
  tone: ACTION_TONES[entry.action]
});

export function filterArmoryLog(entries, query, view) {
  const matches = textMatcher(query);
  const { match } = LOG_VIEWS.find((entry) => entry.value === view) ?? ANY;
  return entries.filter((entry) => match(entry) && matches([entry.action, entry.item_name, entry.item_serial, entry.item_category, entry.actor_name, entry.from_name, entry.to_name, entry.reason, entry.changes, entry.purchase_id]));
}

export function describeArmoryHolder({ action, from_name, to_name }) {
  if (action === "REASSIGNED") return `${from_name ?? "Unknown agent"} → ${to_name ?? "Unknown agent"}`;
  return (["ISSUED", "OPENED", "REOPENED"].includes(action) ? to_name : from_name) ?? "—";
}

export const withSerial = (text, serial) => serial ? `${text} · SN ${serial}` : text;
export const orderCode = ({ number }) => `WO-${String(number).padStart(3, "0")}`;
export const withCount = (name, count) => count > 1 ? `${name} ×${count}` : name;
export const orderTitle = ({ item_name: name, units }) => withCount(name, units.length);
export const describeOrder = (order) => `${orderCode(order)} · ${titleCase(order.kind)}`;
export const describeRequest = (request) => `${titleCase(request.kind)} · ${request.requester_name ?? "Unnamed agent"}`;
export const isPending = ({ status }) => status === "PENDING";
export const itemSearchFields = (item) => [item.name, item.serial, item.notes, item.minimum_rank, item.assignee_name, item.purchase_id, ...item.orders.map(describeOrder)];

export const holderLabel = (item) => item.assigned_to ? item.assignee_name ?? "Unknown agent" : "In armory";

export const unitLabel = (item) => [item.serial ?? "No serial", ...item.orders.map(orderCode)].join(" · ");

export const rankLimitLabel = (ranks, limit) => limit === ranks.at(-1) ? limit : `${limit} and above`;
export const mayHold = (ranks, rank, { minimum_rank: limit }) => !limit || ranks.indexOf(rank) >= ranks.indexOf(limit);

export const personOptions = (people) => people.map(({ user_id: value, agent_name: name, rank }) => ({ value, label: `${name} · ${rank}` }));

const isRequestFor = (item) => (request) => isPending(request) && (request.kind === "ISSUE" ? modelKey(request.item_name) === modelKey(item.name) : request.item_id === item.id);

export const prepareItems = (items, orders, requests) => items.map((item) => {
  const own = orders.filter((order) => order.units.some((unit) => unit.item_id === item.id));
  return { ...item, orders: own.filter((order) => order.status === "OPEN"), service: own.find((order) => order.status === "COMPLETED"), requests: requests.filter(isRequestFor(item)) };
}).sort((a, b) => compareText(a.category, b.category) || compareText(a.name, b.name) || compareText(a.serial, b.serial));
