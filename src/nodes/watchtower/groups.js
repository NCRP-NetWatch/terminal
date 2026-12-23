import { actionBar, blockHeading, card, cell, compose, countStrip, element, fillDatalist, fillRows, itemVisual, kickerOf, linkButton, listOr, orEmpty, part, readout, sheetHead, slot, stage, statList, statusCell, tableWrap, tag, tagList, toned, writeTo } from "../../ui/dom.js";
import { createPicker, focusPressed } from "../../ui/navigation.js";
import { setOptions } from "../../ui/fields.js";
import { historyBlock, notesList, timeline } from "../../ui/dialog.js";
import { rail } from "../../ui/rails.js";
import { removalForm, revisionForm } from "../../ui/forms.js";
import { documentBlock, documentSheet } from "../../ui/markdown.js";
import { documentField } from "../../rules/markdown.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { formatCount, formatList, noneShown, plural, textMatcher, toOptions } from "../../rules/format.js";
import { MEMBER_ROLE, TARGET_FIELDS, entryField, noteField, provenanceFields, readProvenance, revisionOf, traceBody, traceMeta } from "../../rules/watchtower.js";
import { groupCode, groupFor, groupSearchFields, groupTotals, prepareGroups } from "../../rules/groups.js";
import { caseNote } from "../../rules/cases.js";
import { fileLink } from "./case-file.js";

const RECENT_TRACES = 10;
const LOADING = "Loading cyberintelligence…";
const NOT_ASSESSED ={ label: "Not assessed", tone: "neutral" };
const MEMBER_COLUMNS = ["Name", "Role", "Status", "Times Traced", "Last Trace"];
const groupEmblem = (group) => {
  const visual = itemVisual({ image: group.emblem, icon: "groups" });
  if (group.emblem) visual.addEventListener("error", () => visual.replaceWith(itemVisual({ icon: "groups" })), { once: true });
  return visual;
};
export const groupTag = (group, label, onClick) => tag({ label, tone: group.emblemKey, visual: groupEmblem(group), onClick, ariaLabel: onClick && `Open the intelligence file for ${group.name}` });

export function createCyberintel({ rootEl, dialog, images, can, text, getStatuses, getCodes, openTarget, targetLink, findTarget, updateTarget, write, casesFor, openCase, extraBlocks }) {
  const kicker = kickerOf(rootEl);
  const listOf = (category, keep) => getCodes().list(category, keep);
  const choice = (category, code) => getCodes().of(category, code);
  const threatOf = (code) => getCodes().get("threat", code) ?? NOT_ASSESSED;
  const threatOptions = (keep) => [{ value: "", label: NOT_ASSESSED.label }, ...listOf("threat", keep)];
  const searchEl = part(rootEl, "search");
  const viewEl = part(rootEl, "view");
  const addEl = part(rootEl, "add");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const say = writeTo(part(rootEl, "status"));
  const picker = createPicker({ keyOf: (group) => group.id, onPick: renderGroup });
  const canEdit = () => can("watchtower.investigate");
  let groups = [];
  let notice = LOADING;

  const openForm = dialog.formIn(kicker);
  const addEntry = (group, kind, text, details) => write("watchtower_group_add_note", { p_group_id: group.id, p_kind: kind, p_text: text, p_details: details });

  function openGroupForm(group) {
    const values = { ...group, aliases: group?.aliases.join(", ") };
    openForm(group?.name ?? "Add group", {
      submitLabel: group ? "Save group" : "Add group",
      note: group ? "Every change is logged to this file. A renamed group keeps its old name as another name, so its members stay linked." : "Target files whose affiliation matches the name or another name are listed as members.",
      fields: [
        { name: "name", label: "Name", maxLength: 60, list: "watchtowerAffiliationSuggestions", required: true },
        { name: "aliases", label: "Other names, comma-separated", maxLength: 400, wide: true },
        { name: "kind", label: "Type", type: "select", options: listOf("kind", group?.kind) },
        { name: "threat", label: "Street threat", type: "select", options: threatOptions(group?.threat) },
        { name: "net_threat", label: "Net threat", type: "select", options: threatOptions(group?.net_threat) },
        { name: "turf", label: "Turf", maxLength: 160, wide: true, placeholder: "District: sub-districts" }
      ].map((field) => ({ ...field, value: values[field.name] ?? "" })),
      run: (values) => write("watchtower_group_save", {
        p_id: group?.id ?? null,
        p_name: values.name,
        p_aliases: values.aliases.split(",").map((alias) => alias.trim()).filter(Boolean),
        p_kind: values.kind,
        p_turf: values.turf,
        p_threat: values.threat,
        p_net_threat: values.net_threat,
        p_overview: null
      }, picker.select)
    });
  }

  const openOverview = (group) => openForm(group.name, revisionForm({
    submitLabel: "Save overview",
    note: "Who they are, how they operate, leadership, territory and history, organized with headings. Intel entries record later developments.",
    field: documentField("text", "Overview"),
    base: group.overview ?? "",
    save: (text, base) => write("watchtower_group_document", { p_id: group.id, p_text: text, p_base: base })
  }));

  function openIntel(group) {
    openForm(group.name, { submitLabel: "Log intel", fields: [{ name: "kind", label: "Entry type", type: "select", options: listOf("intel") }, ...provenanceFields(getCodes()), entryField("Entry", { required: true })], run: ({ kind, text, ...values }) => addEntry(group, kind, text, readProvenance(values)) });
  }

  function openMember(group) {
    openForm(group.name, {
      submitLabel: "Record member",
      note: `Choose a target on file; targets are filed when a trace is recorded. Their affiliation is set to ${group.name} and the change is logged to their target file.`,
      fields: [{ ...TARGET_FIELDS.name, required: true }, { ...TARGET_FIELDS.role, value: MEMBER_ROLE, options: listOf("role") }],
      run: ({ name, role }) => {
        const record = findTarget(name);
        if (!record) throw new Error("No target file has that name.");
        const filed = group.members.some((member) => member.record === record && !member.unverified);
        return updateTarget(record, { name: record.name, affiliation: filed ? record.affiliation : group.name, status: record.status, role });
      }
    });
  }

  function openLocation(group, location) {
    const edit = {
      submitLabel: location ? "Save location" : "Add location",
      fields: [
        { name: "place", label: "Location", maxLength: 80, required: true, wide: true, value: location?.place ?? "" },
        { name: "district", label: "District", maxLength: 60, list: "watchtowerDistrictSuggestions", value: location?.district ?? "" },
        { name: "type", label: "Type", type: "select", value: location?.type, options: listOf("location", location?.type) },
        noteField("Notes")
      ],
      run: ({ place, district, type, text }) => addEntry(group, "LOCATION", text, { place, district, type })
    };
    if (!location) return openForm(group.name, edit);
    dialog.open({
      kicker,
      title: location.place,
      blocks: [
        { type: "notes", notes: [location.note] },
        { type: "tabs", id: "group-location", heading: "Location", tabs: [
          { id: "update", label: "Update", block: dialog.form(edit) },
          { id: "clear", label: "Clear", block: dialog.form({ submitLabel: "Clear location", note: `Take ${location.place} off ${group.name}'s file? It stays in the intel log.`, fields: [noteField("Reason", { required: true })], run: ({ text }) => addEntry(group, "LOCATION_CLEARED", text, { place: location.place }) }) }
        ] }
      ]
    });
  }

  function openRelation(group) {
    const others = groups.filter((other) => other.id !== group.id);
    if (!others.length) return say("Add another group before recording a relation.");
    openForm(group.name, {
      submitLabel: "Record relation",
      note: "Recorded on both group files.",
      fields: [{ name: "group", label: "Group", type: "select", options: toOptions(others, (other) => other.name) }, { name: "stance", label: "Relation", type: "select", options: listOf("stance") }, noteField("Context")],
      run: ({ group: other, stance, text }) => addEntry(group, "RELATION", text, { group: Number(other), stance })
    });
  }

  const openRemove = (group) => openForm(group.name, removalForm("group", "Cyberintelligence", () => write("watchtower_group_remove", { p_id: group.id })));
  const heading = (text, action, allowed = canEdit()) => blockHeading(text, allowed && action);
  const railEntry = (group) => slot({
    title: group.name,
    label: `${group.name}, ${plural(group.members.length, "member")} on file`,
    tone: threatOf(group.threat).tone,
    visual: groupEmblem(group),
    detail: element("span", "data-label", "On file"),
    count: formatCount(group.members.length)
  });
  const figureCard = ({ record, roleLabel }) => toned(card({ visual: images.frame(images.portraitOf("target", record.id), { size: "avatar", open: false, caption: false }), label: roleLabel, title: record.name, description: `${record.status} · ${plural(record.traces, "trace")}`, ...(can("watchtower.file") && { action: "Open target file", onClick: () => openTarget(record) }) }), getStatuses().toneOf(record.status));

  function memberRow({ record, roleLabel, unverified, lastTrace }) {
    const tone = getStatuses().toneOf(record.status);
    return toned(compose("tr", "", cell(targetLink(record)), compose("td", "", roleLabel, unverified && element("small", "", "Unverified affiliation")), statusCell(record.status, tone), cell(formatCount(record.traces)), cell(getWorldDateLabel(lastTrace, "—"))), tone);
  }

  const traceEntry = ({ note, record, member }) => ({
    ...note,
    text: traceBody(note),
    title: record.name,
    ...(can("watchtower.file") && fileLink(record, openTarget)),
    tone: getStatuses().toneOf(record.status),
    meta: [traceMeta(note), !member && `Filed affiliation: ${record.affiliation || "—"}`].filter(Boolean).join(" · ")
  });

  function caseBlock(group) {
    const cases = casesFor(group);
    return cases.length ? [blockHeading("CASES"), notesList(cases.map((item) => caseNote(item, openCase)), "")] : [];
  }

  function membersTable(group) {
    const body = element("tbody");
    const wrap = tableWrap(MEMBER_COLUMNS, body);
    body.parentElement.setAttribute("aria-label", `${group.name} members on file`);
    fillRows(body, group.members.map(memberRow), "No target files name this group.");
    return wrap;
  }

  function locationRow(group, location) {
    const place = canEdit() ? linkButton(location.place, `Update or clear ${location.place}`, () => openLocation(group, location)) : location.place;
    return { term: choice("location", location.type).label, description: compose("span", "", place, location.district && element("small", "", location.district)) };
  }

  function renderGroup(group) {
    detailEl.hidden = !group;
    if (!group) return;
    const editable = canEdit();
    const threats = [["Street threat", group.threat], ["Net threat", group.net_threat]].map(([term, code]) => [term, threatOf(code)]).map(([term, { label, tone }]) => ({ label: `${term}: ${label}`, tone }));
    detailEl.replaceChildren(
      compose("header", "panel faction-hero",
        stage({ visual: groupEmblem(group), code: groupCode(group.id), variant: "plan" }),
        compose("div", "stack",
          sheetHead(`${groupCode(group.id)} // ${choice("kind", group.kind).label}`, group.name, tagList(threats)),
          group.aliases.length > 0 && element("p", "form-note", `Also filed as ${formatList(group.aliases)}.`),
          statList([
            { label: "Members on file", value: formatCount(group.members.length) },
            { label: "Times traced", value: formatCount(group.traced.length) },
            { label: "Last traced", value: getWorldDateLabel(group.traced[0]?.note.addedAt, "—") },
            { label: "Under investigation", value: formatCount(group.investigated) }
          ]),
          ...actionBar(editable ? [["Edit", () => openGroupForm(group)], ...(can("watchtower.control") ? [["Remove", () => openRemove(group)]] : [])] : [])
        )
      ),
      compose("section", "panel",
        documentSheet(
          rail("gang-territory", "territory", "stack case-rail",
            heading("TERRITORY"),
            element("p", "brief", group.turf || "No turf recorded."),
            heading("LOCATIONS", ["Add", () => openLocation(group)]),
            listOr(group.locations, (rows) => readout(rows.map((location) => locationRow(group, location))), "No locations recorded."),
            heading("RELATIONS", ["Record", () => openRelation(group)]),
            listOr(group.relations, (rows) => readout(rows.map(({ group: other, stance }) => ({ term: tag(choice("stance", stance)), description: groupTag(other, other.name, () => reveal(other.id, true)) }))), "No relations recorded."),
            ...extraBlocks(group),
            historyBlock("FILE HISTORY", group.notes.filter((note) => note.tone === "log"))
          ),
          [
            documentBlock({ label: "OVERVIEW", title: `${group.name} overview`, text: group.overview, empty: "No overview recorded.", stamp: revisionOf(group.notes), actions: [editable && ["Edit overview", () => openOverview(group)]] }),
            heading("INTEL LOG", ["Log intel", () => openIntel(group)], can("watchtower.note")),
            timeline(group.notes.filter((note) => note.tone !== "log"), "No intel recorded.")
          ]
        )
      ),
      compose("section", "panel stack",
        heading("RECENT TRACES"),
        notesList(group.traced.slice(0, RECENT_TRACES).map(traceEntry), "No traces linked to this group.", group.traced.length ? "notes-list faction-traces" : "notes-list"),
        ...caseBlock(group)
      ),
      compose("section", "panel stack faction-members",
        heading("KEY FIGURES", ["Record member", () => openMember(group)]),
        listOr(group.figures, (rows) => compose("div", "card-grid", ...rows.map(figureCard)), "No key figures recorded."),
        heading(`MEMBERS ON FILE (${formatCount(group.members.length)})`),
        membersTable(group)
      )
    );
  }

  function render() {
    const editable = canEdit();
    const matches = textMatcher(searchEl.value);
    const shown = groups.filter((group) => (!viewEl.value || group.kind === viewEl.value) && matches(groupSearchFields(group, getCodes())));
    const totals = groupTotals(groups);
    part(rootEl, "intro").textContent = text(editable ? "watchtower.groups.manage" : "watchtower.groups");
    addEl.hidden = !editable;
    countStrip([["Groups", groups.length], ["Members on file", totals.members], ["Locations", totals.locations], ["Under investigation", totals.investigated]], part(rootEl, "stats"));
    listEl.replaceChildren(...orEmpty(picker.draw(shown, railEntry), noneShown("groups", groups.length, notice)));
  }

  function reveal(id, now = false) {
    searchEl.value = "";
    viewEl.value = "";
    say("");
    picker.select(id);
    if (!now) return;
    render();
    focus();
  }

  const focus = () => focusPressed(listEl);

  for (const control of [searchEl, viewEl]) control.addEventListener("input", render);
  addEl.addEventListener("click", () => openGroupForm());

  return {
    render,
    reveal,
    focus,
    groupFor: (affiliation) => groupFor(groups, affiliation),
    byId: (id) => groups.find((group) => group.id === id),
    all: () => groups,
    names: () => groups.map(({ name }) => name),
    setData(rows, targets) {
      groups = prepareGroups(rows, targets, getCodes());
      setOptions(viewEl, [{ value: "", label: "All groups" }, ...listOf("kind", groups.map((group) => group.kind))]);
      fillDatalist(part(rootEl, "district-suggestions"), listOf("district").map(({ label }) => label));
      notice = "";
      render();
    },
    reset() {
      groups = [];
      notice = LOADING;
      searchEl.value = "";
      viewEl.value = "";
      say("");
      render();
    }
  };
}
