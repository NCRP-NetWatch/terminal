import { blockHeading as heading, button, compose, countStrip, element, kickerOf, part, readout, toned } from "../../ui/dom.js";
import { notesList, renderBlock, timeline } from "../../ui/dialog.js";
import { dossier, fact, filePhoto } from "../../ui/dossier.js";
import { documentBlock } from "../../ui/markdown.js";
import { setOptions } from "../../ui/fields.js";
import { getRelativeLabel, getWorldDateLabel } from "../../rules/dates.js";
import { agentLabel, formatCount, noneShown, plural, textMatcher } from "../../rules/format.js";
import { excerpt } from "../../rules/markdown.js";
import { NOTE_KINDS, TARGET_FIELDS, noteField } from "../../rules/watchtower.js";
import { ACTIVE, reviewLapsed } from "../../rules/bridewell.js";
import { arrestNote, caseLinkButton, idOrNull, lastSeen, locationsReadout } from "./field.js";

export function createMostWanted({ rootEl, dialog, files, can, text, write, wt, data, codeOf, options, choicesOf, caseOptions, caseLink, openCase, goTo, planAction, images, history }) {
  const searchEl = part(rootEl, "search");
  const viewEl = part(rootEl, "view");
  const addEl = part(rootEl, "add");
  const listEl = part(rootEl, "list");
  const kicker = kickerOf(rootEl);
  const openForm = dialog.formIn(kicker);
  const canManage = () => can("bridewell.wanted");
  const order = (entry) => entry.priorityOf.order ?? 99;
  const portraitOf = (target) => target ? images.portraitOf("target", target.id) : null;
  const lastTraced = (target) => target?.lastTrace?.addedAt;
  const logs = new Map();
  const find = (id) => data().wanted.find((row) => row.id === id);
  const change = async (entry, run, done) => {
    const notice = await run();
    logs.set(entry.id, await history("wanted", entry.id));
    files.refresh();
    files.say(done);
    return notice;
  };
  const titleOf = (entry) => `${entry.code} · ${entry.target.name}`;
  const saveArgs = (entry, values = entry) => ({ p_id: entry?.id ?? null, p_priority: values.priority, p_reason: values.reason, p_identifiers: values.identifiers, p_case: idOrNull(values.case ?? values.case_id), p_seen: entry?.updated_at ?? null });

  function openEntryForm(entry, preset = {}) {
    openForm(entry ? titleOf(entry) : "Add to Most Wanted", {
      submitLabel: entry ? "Save entry" : "Add to Most Wanted",
      note: entry ? "A priority change is logged to the target file." : "Select a target on file. A file is opened when a trace is recorded. The notice must state why the target is wanted and how to identify them (SOP D.3.4), and is logged to the target file.",
      fields: [
        ...(entry ? [] : [{ ...TARGET_FIELDS.name, value: preset.name ?? "", required: true }]),
        { name: "priority", label: "Priority", type: "select", value: entry?.priority, options: options("wanted_priority", entry?.priority) },
        { name: "case", label: "Case", type: "select", value: String(entry?.case_id ?? preset.case ?? ""), options: caseOptions() },
        noteField("Why NetWatch wants this target", { name: "reason", value: entry?.reason ?? "", required: true }),
        noteField("Identification: appearance, vehicles, crew, habits", { name: "identifiers", value: entry?.identifiers ?? "" })
      ],
      async run(values) {
        const target = entry?.target ?? wt().findTarget(values.name);
        if (!target) throw new Error("No target file has that name.");
        let id = entry?.id;
        const save = () => write("bridewell_wanted_save", { ...saveArgs(entry, values), p_target: target.id }, (saved) => { id = saved; });
        if (entry) return change(entry, save, "Entry saved.");
        const notice = await save();
        await openProfile(id);
        return notice;
      }
    });
  }

  const openReview = (entry) => openForm(titleOf(entry), {
    submitLabel: "Mark reviewed",
    note: text("bridewell.wanted.review"),
    fields: [],
    run: () => change(entry, () => write("bridewell_wanted_save", { ...saveArgs(entry), p_target: entry.target.id }), "Marked reviewed.")
  });

  const openClose = (entry) => openForm(titleOf(entry), {
    submitLabel: "Take off Most Wanted",
    note: "The entry stays on record, and its closure is logged to the target file. An arrest report may close it when filed.",
    fields: [{ name: "status", label: "Outcome", type: "select", options: options("wanted_close") }, noteField("Reason", { required: true })],
    run: ({ status, text: reason }) => change(entry, () => write("bridewell_wanted_close", { p_id: entry.id, p_status: status, p_text: reason, p_seen: entry.updated_at }), "Taken off Most Wanted.")
  });

  const openPhoto = (entry) => openForm(titleOf(entry), {
    submitLabel: "Upload photo",
    fields: [images.field("Photo", { required: true, profile: "portrait" })],
    run: ({ image }) => change(entry, async () => { await images.upload({ kind: "target", id: entry.target.id, purpose: "portrait", file: image }); await images.load(); }, "Photo saved.")
  });

  function actionsOf(entry) {
    const { target } = entry;
    const active = entry.status === ACTIVE;
    return [
      ...(can("watchtower.file") ? [["Open target file", () => wt().openTarget(target)]] : []),
      ...(can("watchtower.record") ? [["Record trace", () => wt().recordTrace(target)]] : []),
      ...(active ? planAction({ targets: [target.name] }) : []),
      ...(active && canManage() ? [...(reviewLapsed(entry) ? [["Mark reviewed", () => openReview(entry)]] : []), ["Edit", () => openEntryForm(entry)], ["Upload photo", () => openPhoto(entry)], ...(images.portraitOf("target", target.id) ? [["Remove photo", () => void change(entry, async () => { await images.remove(portraitOf(target)); await images.load(); }, "Photo removed.").catch((error) => files.say(error.message))]] : []), ["Take off the list", () => openClose(entry)]] : [])
    ];
  }

  function profile(entry, log) {
    const { target } = entry;
    const status = wt().getStatuses().get(target.status);
    const group = wt().groupFor(target.affiliation);
    const item = entry.case_id && caseLink(entry.case_id);
    const active = entry.status === ACTIVE;
    const last = lastTraced(target);
    const charges = wt().getCharges();
    const offenses = target.notes.filter((note) => note.kind === NOTE_KINDS.SANCTION).map((note) => ({ ...note, title: charges.describe(note.details.sanction, note.details), tone: "warning" })).reverse();
    const section = (label, content) => compose("section", "stack", heading(label), content);
    return dossier({
      visual: filePhoto(images, target.id, target.name),
      code: `${entry.code} // MOST WANTED`,
      name: target.name,
      tags: [{ label: `WANTED · ${entry.priorityOf.label}`, tone: entry.priorityOf.tone ?? "danger" }, { label: entry.statusOf.label, tone: entry.statusOf.tone }, { label: target.status, tone: status?.tone ?? "neutral" }],
      note: toned(compose("div", "", element("p", "engagement", status?.description ?? "No rules of engagement on file for this status."), status?.notice && element("p", "engagement", status.notice)), status?.tone),
      facts: [
        fact("Affiliation", target.affiliation ? wt().groupLink(target.affiliation) : "—"),
        ...(target.role ? [fact("Role", target.roleLabel)] : []),
        ...(group ? [fact("Street threat", codeOf("threat", group.threat).label, codeOf("threat", group.threat).tone)] : []),
        fact("Times traced", formatCount(target.traces)),
        fact("Last seen", last ? `${getWorldDateLabel(last)} (${getRelativeLabel(last)})` : "No trace on file"),
        ...(active ? [fact("Reviewed", getRelativeLabel(entry.updated_at), reviewLapsed(entry) ? "warning" : undefined)] : [])
      ],
      actions: actionsOf(entry),
      side: [
        heading("LISTING"),
        readout([
          fact("Listed", compose("span", "", getWorldDateLabel(entry.issued_at), element("small", "", agentLabel(entry.issued_by_name)))),
          ...(active ? [] : [fact(entry.statusOf.label, compose("span", "", getWorldDateLabel(entry.closed_at), element("small", "", [entry.closing, agentLabel(entry.closed_by_name)].filter(Boolean).join(" · "))))]),
          ...(item ? [fact("Case", caseLinkButton(item, openCase))] : [])
        ]),
        heading(`ARRESTS (${formatCount(entry.arrests.length)})`),
        notesList(entry.arrests.map((arrest) => arrestNote(arrest, goTo, `${arrest.code} · ${getWorldDateLabel(arrest.trace_at)}`)), "No arrests on file."),
        ...(group?.locations.length ? [heading(`KNOWN ${group.name.toUpperCase()} LOCATIONS`), locationsReadout(group.locations, codeOf)] : []),
        ...(log ? [renderBlock(log)] : [])
      ],
      main: [
        documentBlock({ label: "WANTED FOR", text: entry.reason, empty: "No reason recorded." }),
        documentBlock({ label: "DESCRIPTION", text: entry.identifiers, empty: "No identification recorded. A notice must state how to identify the target, such as by appearance, vehicles, crew or habits (SOP D.3.4)." }),
        section("LAST SEEN", timeline(lastSeen(target, 5), "No traces recorded.")),
        section(`OFFENSES ON FILE (${formatCount(offenses.length)})`, timeline(offenses, "No sanctions recorded."))
      ]
    });
  }

  async function openProfile(id) {
    const log = await history("wanted", id);
    logs.set(id, log);
    if (!find(id)?.target) return;
    files.open({ key: `wanted:${id}`, title: () => `${find(id)?.target.name ?? "Removed"} (Most Wanted)`, kicker, draw: () => { const entry = find(id); return entry?.target && profile(entry, logs.get(id)); } });
  }

  function poster(entry) {
    const { target } = entry;
    const last = lastTraced(target);
    const node = toned(button("", () => void openProfile(entry.id), "wanted-poster"), entry.priorityOf.tone ?? "danger");
    node.setAttribute("aria-label", `Open the Most Wanted profile for ${target?.name ?? entry.code}`);
    node.disabled = !target;
    node.append(
      compose("span", "wanted-banner", element("b", "", "WANTED"), element("span", "", entry.priorityOf.label)),
      images.frame(portraitOf(target), { size: "avatar", open: false, caption: false, label: target?.name }),
      compose("span", "wanted-id", element("strong", "", target?.name ?? "Target not loaded"), element("span", "data-label", [target?.affiliation, target?.status].filter(Boolean).join(" · "))),
      element("span", "wanted-for", excerpt(entry.reason, 120)),
      element("small", "data-label", [entry.code, last ? `seen ${getRelativeLabel(last)}` : "no trace on file", entry.arrests.length && plural(entry.arrests.length, "arrest")].filter(Boolean).join(" · "))
    );
    return node;
  }

  function render() {
    addEl.hidden = !canManage();
    setOptions(viewEl, [{ value: ACTIVE, label: "On the list" }, ...options("wanted_close")]);
    const all = data().wanted;
    const matches = textMatcher(searchEl.value);
    const rows = all.filter((entry) => entry.status === (viewEl.value || ACTIVE) && matches([entry.code, entry.target?.name, entry.target?.affiliation, entry.reason, entry.identifiers, entry.priorityOf.label]))
      .sort((a, b) => order(a) - order(b) || Date.parse(b.issued_at) - Date.parse(a.issued_at));
    const active = all.filter((entry) => entry.status === ACTIVE);
    countStrip([["On the list", active.length], ...options("wanted_priority").map(({ value, label }) => [label, active.filter((entry) => entry.priority === value).length]), ["Apprehended", all.filter((entry) => entry.status === "APPREHENDED").length]], part(rootEl, "stats"));
    const bands = choicesOf("wanted_priority").map((choice) => [choice, rows.filter((entry) => entry.priority === choice.value)]).filter(([, entries]) => entries.length);
    listEl.replaceChildren(...(bands.length ? bands.flatMap(([choice, entries]) => [toned(heading(`${choice.label.toUpperCase()} (${formatCount(entries.length)})`), choice.tone), compose("div", "wanted-board", ...entries.map(poster))]) : [element("p", "form-note", noneShown("Most Wanted entries", all.length, ""))]));
  }

  function reveal(id) {
    const entry = data().wanted.find((row) => row.id === id);
    searchEl.value = "";
    if (!entry) return;
    viewEl.value = entry.status;
    render();
    void openProfile(id);
  }

  for (const control of [searchEl, viewEl]) control.addEventListener("input", render);
  addEl.addEventListener("click", () => openEntryForm());

  return { render, reveal, openProfile, canManage, add: (preset) => openEntryForm(null, preset), focus: () => listEl.querySelector("button")?.focus(), reset() { searchEl.value = ""; render(); } };
}
