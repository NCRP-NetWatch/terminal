import { textMatcher } from "./format.js";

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

const HOLDER_VIEWS = {
  all: () => true,
  available: (item) => !item.assigned_to,
  issued: (item) => Boolean(item.assigned_to),
  mine: (item, userId) => item.assigned_to === userId
};

export function filterArmory(items, { category, view, query, userId }) {
  const matches = textMatcher(query);
  const matchesHolder = HOLDER_VIEWS[view] ?? HOLDER_VIEWS.all;
  return items.filter((item) => (!category || item.category === category) && matchesHolder(item, userId) && matches([item.name, item.serial, item.notes, item.assignee_name]));
}

export function filterArmoryLog(entries, query) {
  const matches = textMatcher(query);
  return entries.filter((entry) => matches([entry.action, entry.item_name, entry.item_serial, entry.item_category, entry.actor_name, entry.from_name, entry.to_name, entry.reason, entry.changes]));
}

export function describeArmoryHolder({ action, from_name, to_name }) {
  if (action === "REASSIGNED") return `${from_name ?? "Unknown agent"} → ${to_name ?? "Unknown agent"}`;
  return (action === "ISSUED" ? to_name : from_name) ?? "—";
}
