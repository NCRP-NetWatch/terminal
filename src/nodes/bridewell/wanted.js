import { actionBar, blockHeading as heading, button, compose, countStrip, element, itemVisual, kickerOf, part, readout, sheetHead, stage, tag, tagList, toned } from "../../ui/dom.js";
import { passage } from "../../ui/markdown.js";
import { createPicker, focusPressed } from "../../ui/navigation.js";
import { notesList, timeline } from "../../ui/dialog.js";
import { setOptions } from "../../ui/fields.js";
import { getRelativeLabel, getWorldDateLabel } from "../../rules/dates.js";
import { agentLabel, formatCount, groupByChoice, noneShown, plural, textMatcher } from "../../rules/format.js";
import { excerpt } from "../../rules/markdown.js";
import { TARGET_FIELDS, noteField } from "../../rules/watchtower.js";
import { ACTIVE, reviewLapsed } from "../../rules/bridewell.js";
import { arrestNote, caseLinkButton, idOrNull, lastSeen, locationsReadout } from "./field.js";

export function createMostWanted({ rootEl, dialog, can, text, write, wt, data, codeOf, options, choicesOf, caseOptions, caseLink, openCase, goTo }) {
  const searchEl = part(rootEl, "search");
  const viewEl = part(rootEl, "view");
  const addEl = part(rootEl, "add");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const openForm = dialog.formIn(kickerOf(rootEl));
  const picker = createPicker({ keyOf: (entry) => entry.id, onPick: renderEntry });
  const canManage = () => can("bridewell.wanted");
  const order = (entry) => entry.priorityOf.order ?? 99;
  const visualOf = (target) => itemVisual({ image: wt().groupFor(target?.affiliation)?.emblem, icon: "personnel" });
  const lastTraced = (target) => target?.traceNotes.at(-1)?.addedAt;

  function openEntryForm(entry) {
    openForm(entry ? `${entry.code} · ${entry.target.name}` : "Add to Most Wanted", {
      submitLabel: entry ? "Save entry" : "Add to Most Wanted",
      note: entry ? "A priority change is logged to the target file." : "Choose a target on file; targets are filed when a trace is recorded. The entry is logged to the target file.",
      fields: [
        ...(entry ? [] : [{ ...TARGET_FIELDS.name, required: true }]),
        { name: "priority", label: "Priority", type: "select", value: entry?.priority, options: options("wanted_priority", entry?.priority) },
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

  const openReview = (entry) => openForm(`${entry.code} · ${entry.target.name}`, {
    submitLabel: "Mark reviewed",
    note: text("bridewell.wanted.review"),
    fields: [],
    run: () => write("bridewell_wanted_save", { p_id: entry.id, p_target: entry.target.id, p_priority: entry.priority, p_reason: entry.reason, p_identifiers: entry.identifiers, p_case: entry.case_id, p_seen: entry.updated_at }, (id) => picker.select(id))
  });

  const openClose = (entry) => openForm(`${entry.code} · ${entry.target.name}`, {
    submitLabel: "Take off Most Wanted",
    note: "The entry stays on record and the change is logged to the target file. Filing an arrest report can do this for you.",
    fields: [{ name: "status", label: "Outcome", type: "select", options: options("wanted_close") }, noteField("Reason", { required: true })],
    run: ({ status, text: reason }) => write("bridewell_wanted_close", { p_id: entry.id, p_status: status, p_text: reason, p_seen: entry.updated_at })
  });

  function engagement(status, code) {
    return toned(compose("section", "callout", element("span", "data-label", "Rules of engagement"), tag({ label: code, tone: status?.tone ?? "neutral" }), element("p", "", status?.description ?? "No rules of engagement on file for this status.")), status?.tone ?? "neutral");
  }

  function renderEntry(entry) {
    detailEl.hidden = !entry;
    if (!entry) return;
    const { target } = entry;
    if (!target) return detailEl.replaceChildren(element("p", "form-note", "This target file is not loaded yet."));
    const status = wt().getStatuses().get(target.status);
    const group = wt().groupFor(target.affiliation);
    const item = entry.case_id && caseLink(entry.case_id);
    const active = entry.status === ACTIVE;
    const last = lastTraced(target);
    detailEl.replaceChildren(
      sheetHead(`${entry.code} // MOST WANTED`, target.name, tagList([{ label: entry.priorityOf.label, tone: entry.priorityOf.tone }, { label: entry.statusOf.label, tone: entry.statusOf.tone }])),
      ...actionBar([["Open target file", () => wt().openTarget(target)], ...(active ? [["Plan mission", () => goTo("missions", { plan: target.name })]] : []), ...(active && canManage() ? [...(reviewLapsed(entry) ? [["Mark reviewed", () => openReview(entry)]] : []), ["Edit", () => openEntryForm(entry)], ["Take off the list", () => openClose(entry)]] : [])]),
      compose("div", "case-sheet",
        compose("aside", "stack case-rail",
          stage({ visual: visualOf(target), code: entry.code, variant: "plan" }),
          readout([
            { term: "Times traced", description: formatCount(target.traces) },
            { term: "Last traced", description: last ? compose("span", "", getWorldDateLabel(last), element("small", "", getRelativeLabel(last))) : "—" },
            { term: "Affiliation", description: target.affiliation ? wt().groupLink(target.affiliation) : "—" },
            ...(target.role ? [{ term: "Role", description: target.roleLabel }] : []),
            { term: "Arrests", description: formatCount(entry.arrests.length) },
            { term: "Listed", description: compose("span", "", getWorldDateLabel(entry.issued_at), element("small", "", `by ${agentLabel(entry.issued_by_name)}`)) },
            ...(active ? [{ term: "Reviewed", description: getRelativeLabel(entry.updated_at), tone: reviewLapsed(entry) ? "warning" : undefined }] : []),
            ...(item ? [{ term: "Case", description: caseLinkButton(item, openCase) }] : []),
            ...(active ? [] : [{ term: entry.statusOf.label, description: compose("span", "", getWorldDateLabel(entry.closed_at), element("small", "", [entry.closing, agentLabel(entry.closed_by_name)].filter(Boolean).join(" · "))) }])
          ], "readout readout-stack")
        ),
        compose("div", "stack",
          engagement(status, target.status),
          ...passage("WANTED FOR", entry.reason),
          ...passage("IDENTIFICATION", entry.identifiers || "No identification recorded. Add appearance, vehicles, crew, and habits so agents can recognize this target."),
          heading("LAST SEEN"),
          timeline(lastSeen(target, 5), "No traces recorded."),
          ...(group?.locations.length ? [heading(`KNOWN ${group.name.toUpperCase()} LOCATIONS`), locationsReadout(group.locations, codeOf)] : []),
          heading("ARRESTS"),
          notesList(entry.arrests.map((arrest) => arrestNote(arrest, goTo, `${arrest.code} · ${getWorldDateLabel(arrest.trace_at)}`)), "No arrests on file.")
        )
      )
    );
  }

  function poster(entry) {
    const { target } = entry;
    const last = lastTraced(target);
    const node = toned(button("", null, "pick poster"), entry.priorityOf.tone);
    node.setAttribute("aria-label", `${target?.name ?? "Target"}, ${entry.priorityOf.label}`);
    node.append(
      visualOf(target),
      compose("span", "pick-name", element("strong", "", target?.name ?? "Target not loaded"), element("span", "data-label", [target?.status, plural(target?.traces ?? 0, "trace"), last && `seen ${getRelativeLabel(last)}`].filter(Boolean).join(" · "))),
      element("span", "poster-reason", excerpt(entry.reason, 150))
    );
    return node;
  }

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
    picker.drawList(listEl, { groups: groupByChoice(choicesOf("wanted_priority"), rows, (entry) => entry.priority), entry: poster, emptyText: noneShown("Most Wanted entries", all.length, "") });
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
