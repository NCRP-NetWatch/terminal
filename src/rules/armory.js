export const ARMORY_CATEGORIES = [
  { id: "ARMOR", icon: "armor", label: "ARMOR" },
  { id: "EQUIPMENT", icon: "equipment", label: "EQUIPMENT" },
  { id: "WEAPON", icon: "weapon", label: "WEAPONS" }
];

const HOLDER_VIEWS = {
  all: () => true,
  available: (item) => !item.assigned_to,
  issued: (item) => Boolean(item.assigned_to),
  mine: (item, userId) => item.assigned_to === userId
};

export function filterArmory(items, { category, view, query, userId }) {
  const needle = String(query ?? "").trim().toLowerCase();
  const matchesHolder = HOLDER_VIEWS[view] ?? HOLDER_VIEWS.all;
  return items.filter((item) => (!category || item.category === category)
    && matchesHolder(item, userId)
    && (!needle || [item.name, item.serial, item.notes, item.assignee_name].some((value) => String(value ?? "").toLowerCase().includes(needle))));
}

export function latestArmoryChange(items, log = []) {
  return [...items.flatMap((item) => [item.created_at, item.assigned_at]), ...log.map((entry) => entry.created_at)].filter(Boolean).sort().at(-1);
}

export function describeArmoryMove({ action, from_name, to_name }) {
  const from = from_name ?? (action === "ADDED" ? "Intake" : "Armory");
  const to = to_name ?? (action === "REMOVED" ? "Off record" : "Armory");
  return `${from} → ${to}`;
}
