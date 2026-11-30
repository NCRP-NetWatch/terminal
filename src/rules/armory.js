export const ARMORY_CATEGORIES = [
  { id: "ARMOR", icon: "armor", label: "ARMOR" },
  { id: "EQUIPMENT", icon: "equipment", label: "EQUIPMENT" },
  { id: "WEAPON", icon: "weapon", label: "WEAPONS" }
];

const ARMORY_IMAGES = {
  "kang tao g-58 dian": "./assets/armory/kang-tao-g-58-dian.webp",
  "militech hercules 3ax": "./assets/armory/militech-hercules-3ax.webp",
  "militech m-76e omaha": "./assets/armory/militech-m-76e-omaha.webp",
  "raiju": "./assets/armory/raiju.webp",
  "tsunami kappa": "./assets/armory/tsunami-kappa.webp"
};

export const armoryImageOf = (name) => ARMORY_IMAGES[String(name ?? "").trim().toLowerCase()];

const HOLDER_VIEWS = {
  all: () => true,
  available: (item) => !item.assigned_to,
  issued: (item) => Boolean(item.assigned_to),
  mine: (item, userId) => item.assigned_to === userId
};

const matches = (needle, values) => !needle || values.some((value) => String(value ?? "").toLowerCase().includes(needle));
const needleOf = (query) => String(query ?? "").trim().toLowerCase();

export function filterArmory(items, { category, view, query, userId }) {
  const needle = needleOf(query);
  const matchesHolder = HOLDER_VIEWS[view] ?? HOLDER_VIEWS.all;
  return items.filter((item) => (!category || item.category === category) && matchesHolder(item, userId) && matches(needle, [item.name, item.serial, item.notes, item.assignee_name]));
}

export function filterArmoryLog(entries, query) {
  const needle = needleOf(query);
  return entries.filter((entry) => matches(needle, [entry.action, entry.item_name, entry.item_serial, entry.item_category, entry.actor_name, entry.from_name, entry.to_name, entry.reason, entry.changes]));
}

export function describeArmoryHolder({ action, from_name, to_name }) {
  if (action === "REASSIGNED") return `${from_name ?? "Unknown agent"} → ${to_name ?? "Unknown agent"}`;
  return (action === "ISSUED" ? to_name : from_name) ?? "—";
}
