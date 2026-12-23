import { olderThan } from "./dates.js";
import { agentLabel, compareText, personLabel, recordCode, textMatcher, titleCase } from "./format.js";

export const ARMORY_CATEGORIES = [
  { id: "WEAPON", icon: "weapon", label: "WEAPONS", section: "armory" },
  { id: "ARMOR", icon: "armor", label: "ARMOR", section: "armory" },
  { id: "EQUIPMENT", icon: "equipment", label: "EQUIPMENT", section: "armory" },
  { id: "DAEMON", icon: "daemon", label: "DAEMONS", section: "armory", codex: "daemon" },
  { id: "VEHICLE", icon: "vehicle", label: "VEHICLES", section: "garage" }
];

export const PART_CATEGORIES = [
  { id: "PART", icon: "parts", label: "COMPONENTS", name: "COMPONENT" },
  { id: "SCRAP", icon: "scrap", label: "SCRAP" },
  { id: "SEGMENT", icon: "segments", label: "VEHICLE SEGMENTS", name: "VEHICLE SEGMENT" }
];

const CATEGORIES = new Map([...ARMORY_CATEGORIES, ...PART_CATEGORIES].map((category) => [category.id, category]));
export const DAEMON_CATEGORY = CATEGORIES.get("DAEMON");
export const categoryName = (id) => CATEGORIES.get(id)?.name ?? id;
export const categoryIcon = (id) => CATEGORIES.get(id)?.icon ?? "armory";
export const sectionOf = (category) => CATEGORIES.get(category)?.section ?? "armory";
export const categoriesOf = (section) => ARMORY_CATEGORIES.filter((category) => category.section === section);
export const MODEL_CATEGORIES = ARMORY_CATEGORIES.filter((category) => category !== DAEMON_CATEGORY);
export const typeList = (category) => `${category.toLowerCase()}_type`;
export const typeLabel = (codes, { category, type }) => type ? codes.of(typeList(category), type).label : titleCase(CATEGORIES.get(category)?.label);

export const ORDER_KINDS = [
  { id: "BUILD", icon: "build", label: "BUILD" },
  { id: "MODIFY", icon: "modify", label: "MODIFY" },
  { id: "REPAIR", icon: "repair", label: "REPAIR" }
];

export const isBuild = ({ kind }) => kind === "BUILD";
export const isOpen = ({ status }) => status === "OPEN";
const IN_DEPOT = "In depot";
const ANY = { value: "all", label: "All", match: () => true };

export const ITEM_VIEWS = [
  ANY,
  { value: "available", label: IN_DEPOT, match: (item) => !item.assigned_to },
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
  { value: "open", label: "Open", match: isOpen },
  { value: "mine", label: "Assigned to you", match: (order, userId) => isOpen(order) && order.assigned_to === userId },
  { value: "completed", label: "Completed", match: (order) => order.status === "COMPLETED" },
  { value: "cancelled", label: "Cancelled", match: (order) => order.status === "CANCELLED" },
  ANY
];

export const CUSTODY = Object.freeze(Object.fromEntries(["SUBMITTED", "HELD", "OUT", "RELEASED", "CLOSED"].map((status) => [status, status])));
const HANDOVER_DAYS = 3;
export const handoverLapsed = (row) => row.status === CUSTODY.SUBMITTED && olderThan(row.seized_at, HANDOVER_DAYS);
export const evidenceCode = ({ id }) => recordCode("EV", id);
export const EVIDENCE_VIEWS = [
  { value: "active", label: "In custody", match: (row) => row.status !== CUSTODY.CLOSED },
  { value: "mine", label: "Held by you", match: (row, userId) => row.holder === userId },
  { value: "closed", label: "Closed", match: (row) => row.status === CUSTODY.CLOSED },
  ANY
];

export const REQUEST_VIEWS = [
  ANY,
  ...["PENDING", "APPROVED", "REJECTED", "WITHDRAWN"].map((status) => ({ value: status.toLowerCase(), label: titleCase(status), match: (request) => request.status === status }))
];

export function filterStock(rows, { group, groupOf = (row) => row.category, query = "", searchFields = () => [] }) {
  const matches = textMatcher(query);
  return rows.filter((row) => (!group || groupOf(row) === group) && matches(searchFields(row)));
}

export const unitState = (item) => item.orders.length ? "workshop" : item.assigned_to ? "issued" : "available";
export const unitTone = (item) => ({ workshop: "warning", issued: "case" })[unitState(item)];
export const modelUnits = (items, modelId) => items.filter((item) => item.model_id === modelId);
export const stockTone = ({ available, units }) => available === units.length ? undefined : available ? "case" : "warning";

export const stockModels = (models, items, shown) => models.map((model) => {
  const units = modelUnits(items, model.id);
  return { ...model, units, shown: units.filter((item) => shown.includes(item)), available: units.filter((item) => !item.assigned_to).length };
}).filter((model) => model.shown.length);

const DAEMON_VIEW = {
  issued: { value: "issued", label: "Issued", match: (row) => Boolean(row.item && row.holder) },
  personal: { value: "personal", label: "Personal", match: (row) => !row.item },
  mine: { value: "mine", label: "Yours", match: (row, userId) => row.holder === userId }
};
export const RIG_VIEWS = [ANY, DAEMON_VIEW.issued, DAEMON_VIEW.personal, DAEMON_VIEW.mine];

export const viewCounts = (views, rows, userId) => views.filter((view) => view !== ANY).map(({ label, match }) => [label, rows.filter((row) => match(row, userId)).length]);
export const viewStats = (views, rows, userId) => [["On record", rows.length], ...viewCounts(views, rows, userId)];

export function daemonRows(items, daemons) {
  const info = new Map(daemons.filter((entry) => entry.item_id).map((entry) => [entry.item_id, entry]));
  return [
    ...items.filter((item) => item.category === DAEMON_CATEGORY.id).map((item) => ({ key: item.id, item, type: item.name, nickname: info.get(item.id)?.nickname ?? null, level: info.get(item.id)?.level ?? null, holder: item.assigned_to ?? null, holderName: holderLabel(item) })),
    ...daemons.filter((entry) => entry.owner).map((entry) => ({ key: entry.id, personal: entry, type: entry.type, nickname: entry.nickname, level: entry.level, holder: entry.owner, holderName: agentLabel(entry.owner_name) }))
  ];
}

const isOrderText = (text) => /^WO-\d/.test(text ?? "");
const isOrderEntry = ({ changes, reason }) => isOrderText(changes) || isOrderText(reason);
const isPart = ({ item_category: category }) => PART_CATEGORIES.some(({ id }) => id === category);

const inSection = (section) => (entry) => !isPart(entry) && sectionOf(entry.item_category) === section;

export const LOG_VIEWS = [
  ANY,
  { value: "armory", label: "Armory", match: inSection("armory") },
  { value: "daemons", label: "Daemons", match: (entry) => entry.item_category === DAEMON_CATEGORY.id },
  { value: "garage", label: "Garage", match: inSection("garage") },
  { value: "parts", label: "Parts", match: isPart },
  { value: "orders", label: "Work orders", match: isOrderEntry }
];

export const ACTION_TONES = { ADDED: "case", EDITED: "neutral", ISSUED: "case", RETURNED: "neutral", REASSIGNED: "warning", REMOVED: "danger", RECEIVED: "case", USED: "neutral", OPENED: "warning", COMPLETED: "case", CANCELLED: "neutral", REOPENED: "warning" };

const SHIFT = /^(Assigned|Category|Designation|Keep at least|Model|Name|Purchase ID|Quantity|Rank limit|Serial|Stock|.+ tuning) (.*) → (.*)$/;

function toChange(text) {
  const [, label, from, to] = text.match(SHIFT) ?? [];
  if (label) return label === "Category" ? { label, from: categoryName(from), to: categoryName(to) } : { label, from, to };
  if (isOrderText(text)) return { label: "Order", to: text };
  if (text.startsWith("Units ")) return { label: "Units", to: text.replace(/Units (\w+): (\d+)/g, "$2 $1") };
  const [, part] = text.match(/^(\w+) updated$/) ?? [];
  return part ? { label: part, to: "Updated" } : { label: "Change", to: text };
}

function holderChange({ action, from_name: from, to_name: to }) {
  return { ADDED: { to: IN_DEPOT }, ISSUED: { from: IN_DEPOT, to: agentLabel(to) }, REASSIGNED: { from: agentLabel(from), to: agentLabel(to) }, RETURNED: { from: agentLabel(from), to: IN_DEPOT }, REMOVED: { from: from ?? IN_DEPOT, to: "Off record" } }[action];
}

const orderReason = (entry) => isPart(entry) && entry.reason?.match(/^(WO-\d+ · \w+) · (.*)$/);
export const logReason = (entry) => orderReason(entry)?.[2] ?? entry.reason;

export function logChanges(entry) {
  const { action, changes, purchase_id: purchase } = entry;
  const source = orderReason(entry)?.[1];
  const order = !isPart(entry) && isOrderText(changes);
  const holder = !isPart(entry) && !order && holderChange(entry);
  return [
    ...(holder ? [{ label: "Holder", ...holder }] : []),
    ...(changes?.split("; ") ?? []).map(toChange),
    ...(source ? [{ label: "Order", to: source }] : []),
    ...(order && action !== "EDITED" ? [{ label: "Assigned", to: entry.to_name ?? entry.from_name ?? "Unassigned" }] : []),
    ...(purchase && ["ADDED", "RECEIVED", "OPENED"].includes(action) ? [{ label: "Purchase ID", to: purchase }] : [])
  ];
}

export const describeShift = ({ from, to }) => from === undefined ? to : `${from} → ${to}`;

export function toHistoryNote(entry) {
  const changes = logChanges(entry);
  const details = changes.filter(({ label }) => label !== "Holder").map((change) => `${change.label}: ${describeShift(change)}`);
  return {
    title: [entry.action, ...changes.filter(({ label }) => label === "Holder").map(describeShift)].join(" · "),
    text: logReason(entry) ?? details.join("\n"),
    meta: entry.reason ? details.join(" · ") : "",
    addedAt: entry.created_at,
    author: agentLabel(entry.actor_name),
    tone: ACTION_TONES[entry.action]
  };
}

export function mergeLog(entries) {
  const merged = new Map();
  for (const entry of entries) {
    const serials = entry.item_serial?.split(", ") ?? [];
    const key = JSON.stringify([entry.created_at, entry.action, entry.item_name, entry.item_category, entry.from_name, entry.to_name, entry.changes, entry.reason]);
    const row = merged.get(key) ?? { ...entry, serials: [], units: 0 };
    row.serials.push(...serials);
    row.units += serials.length || 1;
    merged.set(key, row);
  }
  return [...merged.values()];
}

export const withSerial = (text, serial) => serial ? `${text} · SN ${serial}` : text;
export const orderCode = ({ number }) => recordCode("WO", number);
export const withCount = (name, count) => count > 1 ? `${name} ×${count}` : name;
export const orderTitle = ({ item_name: name, units }) => withCount(name, units.length);
export const describeOrder = (order) => `${orderCode(order)} · ${titleCase(order.kind)}`;
export const requesterName = (request) => personLabel(request.requester_name);
export const describeRequest = (request) => `${titleCase(request.kind)} · ${requesterName(request)}`;
export const itemSearchFields = (item) => [item.name, item.model.type_label, item.serial, item.notes, item.minimum_rank, item.assignee_name, item.purchase_id, ...item.orders.map(describeOrder)];

export const holderLabel = (item) => item.assigned_to ? agentLabel(item.assignee_name) : IN_DEPOT;

export const serialLabel = (item) => item.serial ?? "No serial";
export const unitLabel = (item) => [serialLabel(item), ...item.orders.map(orderCode)].join(" · ");

export const rankLimitLabel = (ranks, limit) => limit === ranks.at(-1) ? limit : `${limit} and above`;

export const isWeapon = (item) => item.category === "WEAPON";
export const isDutyWeapon = (item) => isWeapon(item) && !item.minimum_rank;
const signed = new Intl.NumberFormat("en-US", { signDisplay: "always", maximumFractionDigits: 1 });
export const tuneEffect = ({ percent, rounds, effect }, pips) => effect.replace("{percent}", `${signed.format(percent * pips)}%`).replace("{rounds}", signed.format(rounds * pips));
export const tunesOf = ({ tunes, items }, itemId) => tunes.flatMap((tune) => items.filter((row) => row.item_id === itemId && row.tune === tune.key).map((row) => ({ ...row, tune })));

const categoryRank = ({ category }) => ARMORY_CATEGORIES.findIndex(({ id }) => id === category);
const typeRank = (codes, { category, type }) => codes.get(typeList(category), type)?.order ?? Infinity;
const byType = (codes) => (a, b) => categoryRank(a) - categoryRank(b) || (typeRank(codes, a) > typeRank(codes, b)) - (typeRank(codes, a) < typeRank(codes, b)) || compareText(typeLabel(codes, a), typeLabel(codes, b));

export function typeGroups(rows, codes, modelOf = (row) => row) {
  const order = byType(codes);
  const sorted = rows.toSorted((a, b) => order(modelOf(a), modelOf(b)));
  return [...Map.groupBy(sorted, (row) => typeLabel(codes, modelOf(row)))].map(([label, members]) => ({ label, rows: members }));
}

export function rankGroups(models, ranks, codes) {
  const duty = Symbol("Duty Weapons");
  const groups = Map.groupBy(models.toSorted(byType(codes)), (model) => isDutyWeapon(model) ? duty : model.minimum_rank || "");
  return [...new Set([duty, "", ...ranks, ...groups.keys()])].filter((rank) => groups.has(rank)).map((rank) => ({
    label: rank === duty ? "Duty Weapons" : rank ? rankLimitLabel(ranks, rank) : "No rank restriction",
    rows: groups.get(rank)
  }));
}
export const mayHold = (ranks, rank, { minimum_rank: limit }) => !limit || (ranks.includes(limit) && ranks.indexOf(rank) >= ranks.indexOf(limit));

const isRequestFor = (item) => (request) => request.status === "PENDING" && (request.kind === "ISSUE" ? request.model_id === item.model_id : request.item_id === item.id);

export const prepareItems = (items, orders, requests) => items.map((item) => {
  const own = orders.filter((order) => order.units.some((unit) => unit.item_id === item.id));
  return { ...item, orders: own.filter(isOpen), service: own.find((order) => order.status === "COMPLETED"), requests: requests.filter(isRequestFor(item)) };
}).sort((a, b) => compareText(a.category, b.category) || compareText(a.name, b.name) || compareText(a.serial, b.serial));
