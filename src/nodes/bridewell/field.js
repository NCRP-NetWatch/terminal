import { card, linkButton, readout, toned } from "../../ui/dom.js";
import { clipText, codedTitle } from "../../rules/format.js";
import { excerpt } from "../../rules/markdown.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { sanctionReason } from "../../rules/bridewell.js";
import { traceBody, traceMeta, traceText } from "../../rules/watchtower.js";

export const lastSeen = (target, count = 3) => target.traceNotes.slice(-count).reverse().map((note) => ({ ...note, title: "Trace", text: traceBody(note), meta: traceMeta(note) }));
export const caseLinkButton = (item, openCase) => linkButton(codedTitle(item), `Open ${item.code}`, () => openCase(item.id));
export function fillBlank(form, values) {
  for (const [name, value] of Object.entries(values)) {
    const field = form.elements[name];
    if (!field.value && (!field.options || [...field.options].some((option) => option.value === String(value)))) field.value = value ?? "";
  }
}
export const idOrNull = (value) => value ? Number(value) : null;
export const placeOf = (row) => [row?.location, row?.district].filter(Boolean).join(" · ") || "—";
export const locationsReadout = (locations, codeOf) => readout(locations.map((location) => ({ term: codeOf("location", location.type).label, description: [location.place, location.district].filter(Boolean).join(" · ") })));
export const missionNote = (mission, goTo) => ({ title: codedTitle(mission), text: mission.objective, meta: mission.statusOf.label, tone: mission.statusOf.tone, onOpen: () => goTo("missions", mission.id), openLabel: `Open ${mission.code}` });
export const arrestNote = (arrest, goTo, title) => ({ title, text: arrest.report ? excerpt(arrest.report.narrative, 280) : sanctionReason(arrest.text), tone: arrest.report ? "case" : "neutral", onOpen: () => goTo("arrests", arrest.key), openLabel: `Open the arrest on ${getWorldDateLabel(arrest.trace_at)}` });

export function targetCard(target, wt) {
  const status = wt().getStatuses().get(target.status);
  const wanted = wt().wantedOf(target);
  const last = target.traceNotes.at(-1);
  return toned(card({
    label: [target.status, wanted && `MOST WANTED · ${wanted.label}`].filter(Boolean).join(" · "),
    title: target.name,
    description: [status?.description && clipText(status.description, 160), last && `Last seen ${getWorldDateLabel(last.addedAt)}: ${excerpt(traceText(last) || "no notes", 120)}`].filter(Boolean).join(" — "),
    action: "Open target file",
    onClick: () => wt().openTarget(target)
  }), wanted ? "danger" : status?.tone);
}
