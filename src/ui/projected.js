import { createProjection } from "./projection.js";
import { getWorldDateLabel } from "../rules/dates.js";
import { agentLabel, formatCount, plural } from "../rules/format.js";
import { excerpt } from "../rules/markdown.js";

export const factsOf = (entries) => entries.filter(([, value]) => value).map(([term, description]) => ({ term, description }));

export function projected(view, options, model) {
  view.projections ??= new Map();
  const projection = view.projections.get(options.label) ?? createProjection(options);
  view.projections.set(options.label, projection);
  projection.draw(model);
  return projection.el;
}

export const agentNode = ({ user_id: id, agent_name: name, level }, { detail, open, ...extra } = {}) => ({ id: `agent-${id ?? name}`, glyph: "agent", level, name: agentLabel(name), detail, open, openLabel: "Open personnel file", ...extra });

export const targetNode = (record, { images, tone, open, ...extra }) => {
  const photo = images?.portraitOf("target", record.id);
  return {
    id: `target-${record.id}`, glyph: "runner", name: record.name, detail: record.status, tone: record.wanted ? "danger" : tone,
    picture: photo?.id, visual: photo && (() => images.visual(photo, "personnel")),
    facts: factsOf([["Affiliation", record.affiliation], ["Role", record.role && record.roleLabel], ["Times traced", formatCount(record.traces)], ["Last trace", record.lastTrace && getWorldDateLabel(record.lastTrace.addedAt)]]),
    open, openLabel: "Open target file", ...extra
  };
};

export const groupNode = (group, { open, ...extra } = {}) => ({
  id: `group-${group.id}`, glyph: "organization", name: group.name, tone: group.emblemKey, detail: plural(group.members.length, "individual"),
  image: group.emblem, icon: "groups",
  facts: factsOf([["Turf", group.turf], ["Individuals on file", formatCount(group.members.length)], ["Locations", group.locations.length && formatCount(group.locations.length)]]),
  open, openLabel: "Open organization file", ...extra
});

export const caseNode = (item, { open, ...extra } = {}) => ({
  id: `case-${item.id}`, glyph: "case", mono: item.code.split("-").at(-1), code: item.code, name: item.title, detail: [item.code, item.statusOf.label].join(" · "), tone: item.statusOf.tone,
  facts: factsOf([["Lead", item.moved ? undefined : item.lead_name ?? "Unassigned"], ["Deadline", item.due_on && getWorldDateLabel(item.due_on)], ["Subjects", item.subjects?.length && formatCount(item.subjects.length)]]),
  open, openLabel: item.moved ? "Read the notice" : "Open case", ...extra
});

export const missionNode = (mission, { open, ...extra } = {}) => ({
  id: `mission-${mission.id}`, glyph: "mission", mono: mission.code.split("-").at(-1), code: mission.code, name: mission.title, detail: [mission.code, mission.statusOf.label].join(" · "), tone: mission.statusOf.tone,
  facts: factsOf([["Lead", mission.lead_name ?? "Unassigned"], ["Starts", getWorldDateLabel(mission.starts_at, "Not set")]]),
  text: excerpt(mission.objective ?? "", 220), open, openLabel: "Open mission", ...extra
});

export const placeNode = (place, detail) => ({ id: `place-${place.place}`, glyph: "place", name: place.place, detail: [detail, place.district].filter(Boolean).join(" · ") });

const DAY = 86_400_000;
const NOW = 600_000;
export const instantOf = (value) => value ? Date.parse(value.length === 10 ? `${value}T20:00:00Z` : value) : undefined;
export const dayTicks = (stamps) => [...Map.groupBy(stamps.filter(Boolean).toSorted((a, b) => instantOf(a) - instantOf(b)), (stamp) => getWorldDateLabel(stamp))].map(([label, [first]]) => ({ at: instantOf(first), label: label.replace(/,? \d{4}$/, "") }));
export const nowIn = (stamps) => { const times = stamps.map(instantOf).filter(Boolean); return Date.now() - Math.max(...times) < 60 * DAY ? Math.floor(Date.now() / NOW) * NOW : undefined; };
