import { actionBar, blockHeading as heading, countStrip, element, itemVisual, kickerOf, orEmpty, part, readout, sheetHead, slot, statList, tagList } from "../../ui/dom.js";
import { createPicker, focusPressed } from "../../ui/navigation.js";
import { notesList } from "../../ui/dialog.js";
import { setOptions } from "../../ui/fields.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { agentLabel, formatCount, noneShown, textMatcher } from "../../rules/format.js";
import { TARGET_FIELDS, noteField } from "../../rules/watchtower.js";
import { ACTIVE } from "../../rules/bridewell.js";
import { arrestNote, caseLinkButton, idOrNull, lastSeen, locationsReadout } from "./field.js";

export function createMostWanted({ rootEl, dialog, can, text, write, wt, data, codeOf, options, caseOptions, caseLink, openCase, goTo }) {
  const searchEl = part(rootEl, "search");
  const viewEl = part(rootEl, "view");
  const addEl = part(rootEl, "add");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const openForm = dialog.formIn(kickerOf(rootEl));
  const picker = createPicker({ keyOf: (entry) => entry.id, onPick: renderEntry });
  const canManage = () => can("bridewell.wanted");
  const order = (entry) => entry.priorityOf.order ?? 99;

  function openEntryForm(entry) {
    openForm(entry ? `${entry.code} · ${entry.target.name}` : "Add to Most Wanted", {
      submitLabel: entry ? "Save entry" : "Add to Most Wanted",
      note: entry ? "A priority change is logged to the target file." : "Choose a target on file; targets are filed when a trace is recorded. The entry is logged to the target file.",
      fields: [
        ...(entry ? [] : [{ ...TARGET_FIELDS.name, required: true }]),
        { name: "priority", label: "Priority", type: "select", value: entry?.priority, options: options("wanted_priority") },
        { name: "case", label: "Case", type: "select", value: entry?.case_id ? String(entry.case_id) : "", options: caseOptions() },
        noteField("Why NetWatch wants this target", { name: "reason", value: entry?.reason ?? "", required: true }),
        noteField("Identification: appearance, vehicles, crew, habits", { name: "identifiers", value: entry?.identifiers ?? "" })
      ],
      run: (values) => {
        const target = entry?.target ?? wt().findTarget(values.name);
        if (!target) throw new Error("No target file has that name.");
        return write("bridewell_wanted_save", { p_id: entry?.id ?? null, p_target: target.id, p_priority: values.priority, p_reason: values.reason, p_identifiers: values.identifiers, p_case: idOrNull(values.case), p_seen: entry?.updated_at ?? null }, (id) => picker.select(id));
      }
    });
  }

  const openClose = (entry) => openForm(`${entry.code} · ${entry.target.name}`, {
    submitLabel: "Take off Most Wanted",
    note: "The entry stays on record and the change is logged to the target file. Filing an arrest report can do this for you.",
    fields: [{ name: "status", label: "Outcome", type: "select", options: options("wanted_close") }, noteField("Reason", { required: true })],
    run: ({ status, text: reason }) => write("bridewell_wanted_close", { p_id: entry.id, p_status: status, p_text: reason, p_seen: entry.updated_at })
  });

  function renderEntry(entry) {
    detailEl.hidden = !entry;
    if (!entry) return;
    const { target } = entry;
    if (!target) return detailEl.replaceChildren(element("p", "form-note", "This target file is not loaded yet."));
    const status = wt().getStatuses().get(target.status);
    const group = wt().groupFor(target.affiliation);
    const item = entry.case_id && caseLink(entry.case_id);
    const active = entry.status === ACTIVE;
    detailEl.replaceChildren(
      sheetHead(`${entry.code} // ${entry.priorityOf.label}`, target.name, tagList([{ label: entry.priorityOf.label, tone: entry.priorityOf.tone }, { label: entry.statusOf.label, tone: entry.statusOf.tone }, { label: target.status, tone: status?.tone ?? "neutral" }])),
      statList([
        { label: "Times traced", value: formatCount(target.traces) },
        { label: "Last traced", value: getWorldDateLabel(target.traceNotes.at(-1)?.addedAt, "—") },
        { label: "Listed", value: getWorldDateLabel(entry.issued_at) },
        { label: "Arrests", value: formatCount(entry.arrests.length) }
      ]),
      ...actionBar([["Open target file", () => wt().openTarget(target)], ...(active && canManage() ? [["Edit", () => openEntryForm(entry)], ["Take off the list", () => openClose(entry)]] : []), ...(active ? [["Plan mission", () => goTo("missions", { plan: target.name })]] : [])]),
      readout([
        { term: "Rules of engagement", description: status?.description ?? "—" },
        { term: "Wanted for", description: entry.reason },
        { term: "Identification", description: entry.identifiers || "None recorded." },
        { term: "Affiliation", description: target.affiliation ? wt().groupLink(target.affiliation) : "—" },
        { term: "Listed by", description: agentLabel(entry.issued_by_name) },
        ...(item ? [{ term: "Case", description: caseLinkButton(item, openCase) }] : []),
        ...(active ? [] : [{ term: entry.statusOf.label, description: `${entry.closing ?? ""} (${agentLabel(entry.closed_by_name)}, ${getWorldDateLabel(entry.closed_at)})` }])
      ], "readout readout-stack"),
      heading("LAST SEEN"),
      notesList(lastSeen(target), "No traces recorded."),
      ...(group?.locations.length ? [heading(`KNOWN ${group.name.toUpperCase()} LOCATIONS`), locationsReadout(group.locations, codeOf)] : []),
      heading("ARRESTS"),
      notesList(entry.arrests.map((arrest) => arrestNote(arrest, goTo, `${arrest.code} · ${getWorldDateLabel(arrest.trace_at)}`)), "No arrests on file.")
    );
  }

  const slotEntry = (entry) => slot({
    title: entry.target?.name ?? "Target not loaded",
    label: `${entry.target?.name ?? "Target"}, ${entry.priorityOf.label}`,
    tone: entry.priorityOf.tone,
    visual: itemVisual({ image: wt().groupFor(entry.target?.affiliation)?.emblem, icon: "personnel" }),
    detail: element("span", "data-label", [entry.priorityOf.label, entry.target?.status].filter(Boolean).join(" · ")),
    count: formatCount(entry.target?.traces ?? 0),
    total: entry.target?.traces === 1 ? " trace" : " traces"
  });

  function render() {
    part(rootEl, "intro").textContent = text("bridewell.wanted");
    addEl.hidden = !canManage();
    setOptions(viewEl, [{ value: ACTIVE, label: "On the list" }, ...options("wanted_close")]);
    const all = data().wanted;
    const matches = textMatcher(searchEl.value);
    const rows = all.filter((entry) => entry.status === (viewEl.value || ACTIVE) && matches([entry.code, entry.target?.name, entry.target?.affiliation, entry.reason, entry.identifiers, entry.priorityOf.label]))
      .sort((a, b) => order(a) - order(b) || Date.parse(b.issued_at) - Date.parse(a.issued_at));
    const active = all.filter((entry) => entry.status === ACTIVE);
    countStrip([["On the list", active.length], ...options("wanted_priority").map(({ value, label }) => [label, active.filter((entry) => entry.priority === value).length]), ["Apprehended", all.filter((entry) => entry.status === "APPREHENDED").length]], part(rootEl, "stats"));
    listEl.replaceChildren(...orEmpty(picker.draw(rows, slotEntry), noneShown("Most Wanted entries", all.length, "")));
  }

  function reveal(id) {
    const entry = data().wanted.find((row) => row.id === id);
    searchEl.value = "";
    if (entry) viewEl.value = entry.status;
    picker.select(id);
  }

  for (const control of [searchEl, viewEl]) control.addEventListener("input", render);
  addEl.addEventListener("click", () => openEntryForm());

  return { render, reveal, focus: () => focusPressed(listEl), reset() { searchEl.value = ""; render(); } };
}
