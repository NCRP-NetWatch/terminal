import { actionBar, button, card, cell, compose, countStrip, element, fillDatalist, fillRows, itemVisual, linkButton, listOr, orEmpty, part, readout, slot, stage, statusCell, tag, tagList, toned, writeTo } from "../../ui/dom.js";
import { createPicker, focusPressed } from "../../ui/navigation.js";
import { setOptions } from "../../ui/fields.js";
import { notesList } from "../../ui/dialog.js";
import { removalForm } from "../../ui/forms.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { formatCount, formatList, plural, textMatcher } from "../../rules/format.js";
import { MEMBER_ROLE, TARGET_FIELDS, noteField, reportedAffiliation } from "../../rules/watchtower.js";
import { groupCode, groupFor, groupSearchFields, groupTotals, prepareGroups } from "../../rules/groups.js";
import { fileLink } from "./case-file.js";

const INTROS = {
  manage: "One file per gang or group. Target files whose affiliation names a group, or one of its other names, are its members; a trailing ? marks an unverified affiliation. Roles are kept on each target file, and every trace reporting the group is linked here.",
  view: "Gangs and groups on file: turf, threat, key figures, members, known locations, and recent traces. INVESTIGATIONS flag holders keep these files."
};
const RECENT_TRACES = 10;
const LOADING = "Loading gang intelligence…";
const NOT_ASSESSED = { label: "Not assessed", tone: "neutral" };
const MEMBER_COLUMNS = ["Name", "Role", "Status", "Times Traced", "Last Trace"];
const groupEmblem = (group) => itemVisual({ image: group.emblem, icon: "groups" });
export const gangTag = (group, label, onClick) => tag({ label, tone: group.emblemKey, visual: groupEmblem(group), onClick, ariaLabel: `Open gang intelligence for ${group.name}` });

export function createGangIntel({ rootEl, dialog, can, getStatuses, getCodes, openTarget, targetLink, findTarget, updateTarget, write }) {
  const kicker = rootEl.querySelector(".kicker").textContent;
  const listOf = (category) => getCodes().list(category);
  const choice = (category, code) => getCodes().get(category, code) ?? { label: code };
  const threatOf = (code) => getCodes().get("threat", code) ?? NOT_ASSESSED;
  const threatOptions = () => [{ value: "", label: NOT_ASSESSED.label }, ...listOf("threat")];
  const searchEl = part(rootEl, "search");
  const viewEl = part(rootEl, "view");
  const addEl = part(rootEl, "add");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const say = writeTo(part(rootEl, "status"));
  const picker = createPicker({ keyOf: (group) => group.id, onPick: renderGroup });
  const canInvestigate = () => can("watchtower.investigate");
  let groups = [];
  let notice = LOADING;

  const openForm = (title, block) => dialog.open({ kicker, title, blocks: [dialog.form(block)] });
  const addEntry = (group, kind, text, details) => write("watchtower_group_add_note", { p_group_id: group.id, p_kind: kind, p_text: text, p_details: details });

  function openGroupForm(group) {
    const values = { ...group, aliases: group?.aliases.join(", ") };
    openForm(group?.name ?? "Add group", {
      submitLabel: group ? "Save group" : "Add group",
      note: group ? "Every change is logged to this file. A renamed group keeps its old name as another name, so its members stay linked." : "Target files whose affiliation matches the name or another name are listed as members.",
      fields: [
        { name: "name", label: "Name", maxLength: 60, list: "watchtowerAffiliationSuggestions", required: true },
        { name: "aliases", label: "Other names, comma-separated", maxLength: 400, wide: true },
        { name: "kind", label: "Type", type: "select", options: listOf("kind") },
        { name: "threat", label: "Street threat", type: "select", options: threatOptions() },
        { name: "net_threat", label: "Net threat", type: "select", options: threatOptions() },
        { name: "turf", label: "Turf", maxLength: 160, wide: true, placeholder: "District: sub-districts" },
        noteField("Overview", { name: "overview", rows: 6 })
      ].map((field) => ({ ...field, value: values[field.name] ?? "" })),
      run: (values) => write("watchtower_group_save", {
        p_id: group?.id ?? null,
        p_name: values.name,
        p_aliases: values.aliases.split(",").map((alias) => alias.trim()).filter(Boolean),
        p_kind: values.kind,
        p_turf: values.turf,
        p_threat: values.threat,
        p_net_threat: values.net_threat,
        p_overview: values.overview
      }, picker.select)
    });
  }

  function openIntel(group) {
    openForm(group.name, { submitLabel: "Log intel", fields: [{ name: "kind", label: "Entry type", type: "select", options: listOf("intel") }, noteField("Entry", { required: true })], run: ({ kind, text }) => addEntry(group, kind, text) });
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
        { name: "type", label: "Type", type: "select", value: location?.type, options: listOf("location") },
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
      fields: [{ name: "group", label: "Group", type: "select", options: others.map(({ id, name }) => ({ value: String(id), label: name })) }, { name: "stance", label: "Relation", type: "select", options: listOf("stance") }, noteField("Context")],
      run: ({ group: other, stance, text }) => addEntry(group, "RELATION", text, { group: Number(other), stance })
    });
  }

  const openRemove = (group) => openForm(group.name, { ...removalForm("group", "Gang Intelligence"), run: () => write("watchtower_group_remove", { p_id: group.id }) });
  const heading = (text, action) => canInvestigate() ? compose("div", "stat-row", element("h4", "block-heading", text), button(...action)) : element("h4", "block-heading", text);
  const railEntry = (group) => slot({
    title: group.name,
    label: `${group.name}, ${plural(group.members.length, "member")} on file`,
    tone: threatOf(group.threat).tone,
    visual: groupEmblem(group),
    detail: element("span", "data-label", "On file"),
    count: formatCount(group.members.length)
  });
  const figureCard = ({ record, roleLabel }) => toned(card({ label: roleLabel, title: record.name, description: `${record.status} · ${plural(record.traces, "trace")}`, action: "Open target file", onClick: () => openTarget(record) }), getStatuses().toneOf(record.status));

  function memberRow({ record, roleLabel, unverified, lastTrace }) {
    const tone = getStatuses().toneOf(record.status);
    return toned(compose("tr", "", cell(targetLink(record)), compose("td", "", roleLabel, unverified && element("small", "", "Unverified affiliation")), statusCell(record.status, tone), cell(formatCount(record.traces)), cell(getWorldDateLabel(lastTrace, "—"))), tone);
  }

  const traceEntry = ({ note, record, member }) => ({
    ...note,
    title: record.name,
    ...fileLink(record, openTarget),
    tone: getStatuses().toneOf(record.status),
    meta: [reportedAffiliation(note) && `Reported affiliation: ${reportedAffiliation(note)}`, !member && `Filed affiliation: ${record.affiliation || "—"}`].filter(Boolean).join(" · ")
  });

  function membersTable(group) {
    const body = element("tbody");
    const table = compose("table", "", compose("thead", "", compose("tr", "", ...MEMBER_COLUMNS.map((label) => Object.assign(element("th", "", label), { scope: "col" })))), body);
    table.setAttribute("aria-label", `${group.name} members on file`);
    fillRows(body, group.members.map(memberRow), "No target files name this group.");
    return compose("div", "table-wrap", table);
  }

  function locationRow(group, location) {
    const place = canInvestigate() ? linkButton(location.place, `Update or clear ${location.place}`, () => openLocation(group, location)) : location.place;
    return { term: choice("location", location.type).label, description: compose("span", "", place, location.district && element("small", "", location.district)) };
  }

  function renderGroup(group) {
    detailEl.hidden = !group;
    if (!group) return;
    const investigate = canInvestigate();
    const threats = [["Street threat", group.threat], ["Net threat", group.net_threat]].map(([term, code]) => [term, threatOf(code)]).map(([term, { label, tone }]) => ({ label: `${term}: ${label}`, tone }));
    detailEl.replaceChildren(
      compose("aside", "panel stack",
        stage({ visual: groupEmblem(group), code: groupCode(group.id), variant: "plan" }),
        readout([
          { term: "Turf", description: group.turf || "—" },
          { term: "Members on file", description: formatCount(group.members.length) },
          { term: "Times traced", description: formatCount(group.traced.length) },
          { term: "Last traced", description: getWorldDateLabel(group.traced[0]?.note.addedAt, "—") },
          ...(investigate ? [{ term: "Open cases", description: formatCount(group.openCases) }] : [])
        ]),
        group.aliases.length > 0 && element("p", "form-note", `Also filed as ${formatList(group.aliases)}.`),
        ...actionBar(investigate ? [["Edit", () => openGroupForm(group)], ...(can("watchtower.control") ? [["Remove", () => openRemove(group)]] : [])] : []),
        heading("LOCATIONS", ["Add", () => openLocation(group)]),
        listOr(group.locations, (rows) => readout(rows.map((location) => locationRow(group, location))), "No locations recorded."),
        heading("RELATIONS", ["Record", () => openRelation(group)]),
        listOr(group.relations, (rows) => readout(rows.map(({ group: other, stance }) => ({ term: tag(choice("stance", stance)), description: gangTag(other, other.name, () => reveal(other.id, true)) }))), "No relations recorded.")
      ),
      compose("div", "panel stack",
        compose("header", "sheet-head", element("span", "data-label", `${groupCode(group.id)} // ${choice("kind", group.kind).label}`), element("h3", "", group.name), tagList(threats)),
        group.overview && element("p", "note-text", group.overview),
        heading("KEY FIGURES", ["Record member", () => openMember(group)]),
        listOr(group.figures, (rows) => compose("div", "card-grid", ...rows.map(figureCard)), "No key figures recorded."),
        element("h4", "block-heading", `MEMBERS ON FILE (${formatCount(group.members.length)})`),
        membersTable(group),
        element("h4", "block-heading", "RECENT TRACES"),
        notesList(group.traced.slice(0, RECENT_TRACES).map(traceEntry), "No traces linked to this group."),
        heading("INTEL LOG", ["Log intel", () => openIntel(group)]),
        notesList(group.notes.toReversed(), "No intel recorded.")
      )
    );
  }

  function render() {
    const investigate = canInvestigate();
    const matches = textMatcher(searchEl.value);
    const shown = groups.filter((group) => (!viewEl.value || group.kind === viewEl.value) && matches(groupSearchFields(group, getCodes())));
    const totals = groupTotals(groups);
    part(rootEl, "intro").textContent = investigate ? INTROS.manage : INTROS.view;
    addEl.hidden = !investigate;
    countStrip([["Groups", groups.length], ["Members on file", totals.members], ["Locations", totals.locations], ...(investigate ? [["Open cases", totals.openCases]] : [])], part(rootEl, "stats"));
    listEl.replaceChildren(...orEmpty(picker.draw(shown, railEntry), notice || (groups.length ? "No groups match this view." : "No groups recorded.")));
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
    names: () => groups.map(({ name }) => name),
    setData(rows, targets) {
      groups = prepareGroups(rows, targets, getCodes());
      setOptions(viewEl, [{ value: "", label: "All groups" }, ...listOf("kind")]);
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
