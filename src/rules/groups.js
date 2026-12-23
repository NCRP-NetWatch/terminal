import { compareText, foldText, recordCode, slugOf, sumOf } from "./format.js";
import { MEMBER_ROLE, normalizeNotes, provenanceOf, reportedAffiliation } from "./watchtower.js";

const LOG_ENTRIES = { LOCATION: "Location", LOCATION_CLEARED: "Location cleared", RELATION: "Relation", EDIT: "Record edit" };
const EMBLEMS = new Set(["6th-street", "aldecaldos", "animals", "arasaka", "maelstrom", "militech", "netwatch", "the-mox", "tyger-claws", "valentinos", "voodoo-boys", "wraiths"]);

const groupKey = (value) => foldText(value).replace(/[\s?]+$/, "");
export const groupCode = (id) => recordCode("GRP", id);
const emblemOf = (names) => {
  const emblemKey = names.map(slugOf).find((slug) => EMBLEMS.has(slug));
  return { emblemKey, emblem: emblemKey && `./assets/groups/${emblemKey}.webp` };
};
export const NETWATCH = emblemOf(["NetWatch"]);
export const groupFor = (groups, affiliation) => groupKey(affiliation) && groups.find((group) => group.keys.has(groupKey(affiliation)));

const newestFirst = (a, b) => (Date.parse(b.note.addedAt) || 0) - (Date.parse(a.note.addedAt) || 0);

export function prepareGroups(rows, targets, codes) {
  const kinds = Object.fromEntries([...codes.all("intel").map(({ value }) => value), ...Object.keys(LOG_ENTRIES)].map((kind) => [kind, kind]));
  const ranked = (category, key) => (a, b) => (codes.get(category, a[key])?.order ?? 0) - (codes.get(category, b[key])?.order ?? 0) || compareText(a.name, b.name);
  const toEntry = (note) => {
    const intel = codes.get("intel", note.kind);
    const { reliability, meta } = provenanceOf(note.details, codes);
    return { ...note, title: [intel?.label ?? LOG_ENTRIES[note.kind], reliability?.label].filter(Boolean).join(" · "), tone: intel ? intel.tone : "log", meta: meta.join(" · ") };
  };

  function prepareGroup(row) {
    const notes = normalizeNotes(row.notes, kinds).map(toEntry);
    const aliases = row.aliases ?? [];
    const keys = new Set([row.name, ...aliases].map(groupKey).filter(Boolean));
    const inGroup = (affiliation) => keys.has(groupKey(affiliation));
    const places = new Map();
    const ties = new Map();
    for (const note of notes) {
      const { kind, details } = note;
      if (kind === "LOCATION") places.set(foldText(details.place), { ...details, name: details.place, note });
      if (kind === "LOCATION_CLEARED") places.delete(foldText(details.place));
      if (kind === "RELATION") ties.set(Number(details.group), details.stance);
    }
    const members = targets.filter((record) => inGroup(record.affiliation))
      .map((record) => ({ record, name: record.name, role: record.role ?? MEMBER_ROLE, roleLabel: codes.label("role", record.role ?? MEMBER_ROLE), unverified: /\?\s*$/.test(record.affiliation), lastTrace: record.traceNotes.at(-1)?.addedAt }))
      .sort(ranked("role", "role"));
    const traced = targets.flatMap((record) => record.traceNotes
      .filter((note) => inGroup(reportedAffiliation(note) || record.affiliation))
      .map((note) => ({ note, record, member: inGroup(record.affiliation) }))).sort(newestFirst);
    return {
      ...row,
      aliases,
      notes,
      keys,
      ties,
      members,
      figures: members.filter(({ record }) => record.role),
      traced,
      locations: [...places.values()].sort(ranked("location", "type")),
      ...emblemOf([row.name, ...aliases]),
      investigated: members.filter(({ record }) => record.openCases.length).length
    };
  }

  const groups = rows.map(prepareGroup).sort((a, b) => compareText(a.name, b.name));
  const byId = new Map(groups.map((group) => [group.id, group]));
  for (const group of groups) {
    group.relations = [...group.ties].filter(([id, stance]) => stance !== "NONE" && byId.has(id)).map(([id, stance]) => ({ group: byId.get(id), stance })).sort((a, b) => compareText(a.group.name, b.group.name));
  }
  return groups;
}

export const groupSearchFields = (group, codes) => [group.name, ...group.aliases, codes.label("kind", group.kind), group.turf, group.overview, ...group.members.map(({ name }) => name), ...group.locations.flatMap(({ place, district }) => [place, district])];
export const groupTotals = (groups) => ({ members: sumOf(groups, ({ members }) => members.length), locations: sumOf(groups, ({ locations }) => locations.length), investigated: sumOf(groups, ({ investigated }) => investigated) });
