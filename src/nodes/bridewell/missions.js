import { actionBar, blockHeading as heading, codedPick, compose, countStrip, element, kickerOf, listOr, part, phases, readout, sheetHead, tagList } from "../../ui/dom.js";
import { documentBlock, documentSheet, passage } from "../../ui/markdown.js";
import { documentField, excerpt } from "../../rules/markdown.js";
import { rail } from "../../ui/rails.js";
import { createPicker, focusPressed } from "../../ui/navigation.js";
import { historyBlock, notesList, timeline } from "../../ui/dialog.js";
import { NODES } from "../../access.js";
import { removalForm, showField } from "../../ui/forms.js";
import { fromWorldInput, getRelativeLabel, getWorldDateTimeLabel, toWorldInput } from "../../rules/dates.js";
import { agentLabel, codedTitle, formatCount, groupByChoice, noneShown, plural, textMatcher, toOptions } from "../../rules/format.js";
import { TARGET_FIELDS, entryField, noteField } from "../../rules/watchtower.js";
import { ACTIVE, MISSION_ENDS } from "../../rules/bridewell.js";
import { caseLinkButton, idOrNull, locationsReadout, placeOf, targetCard } from "./field.js";

const ACK = "ACK";
const LOG_KINDS = new Set(["UPDATE", "STATUS", ACK]);

export function createMissions({ rootEl, dialog, can, text, write, wt, data, codeOf, options, caseOptions, agentOptions, caseLink, openCase, openGroup, goTo }) {
  const searchEl = part(rootEl, "search");
  const addEl = part(rootEl, "add");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const openForm = dialog.formIn(kickerOf(rootEl));
  const picker = createPicker({ keyOf: (mission) => mission.id, onPick: renderMission });
  const startLabel = (mission) => getWorldDateTimeLabel(mission.starts_at, "Not set");

  function openPlan(mission, preset = {}) {
    const names = mission?.targets.map((target) => target.name) ?? preset.targets ?? [];
    openForm(mission ? codedTitle(mission) : "Plan mission", {
      submitLabel: mission ? "Save mission" : "Plan mission",
      note: "Brief planned Blackwall or faction work before deployment. Record separate approvals and district risks (SOP C.3 and E.1). A changed covered plan returns to Planned. Respond to unexpected threats immediately.",
      fields: [
        { name: "title", label: "Mission", value: mission?.title ?? "", maxLength: 120, required: true, wide: true },
        { name: "starts", label: "Starts (Pacific)", type: "datetime-local", value: mission?.starts_at ? toWorldInput(mission.starts_at) : "" },
        { name: "lead", label: "Lead", type: "select", value: mission?.lead ?? "", options: [{ value: "", label: "Myself" }, ...agentOptions((agent) => agent.can_lead)] },
        { name: "district", label: "District", value: mission?.district ?? "", maxLength: 80, list: "watchtowerDistrictSuggestions" },
        { name: "location", label: "Location", value: mission?.location ?? "", maxLength: 160 },
        { name: "case", label: "Case", type: "select", value: mission?.case_id ? String(mission.case_id) : "", options: caseOptions() },
        noteField("Objective", { name: "objective", value: mission?.objective ?? "", required: true }),
        { name: "targets", label: "Targets", type: "rows", columns: [{ ...TARGET_FIELDS.name, label: "Target name" }], value: names.map((name) => ({ name })), addLabel: "Add target", maxRows: Infinity },
        { name: "groups", label: "Groups", type: "checkboxes", value: mission?.group_ids.map(String) ?? [], options: toOptions(wt().groups(), (group) => group.name) },
        { name: "team", label: "Team", type: "checkboxes", value: mission?.team.map(({ user_id: id }) => id) ?? [], options: agentOptions() },
        { name: "coverage", label: "Advance notice (SOP C.3)", type: "select", required: true, wide: true,
          options: [{ value: "", label: "Assess the operation" }, { value: "covered", label: "Planned Blackwall or faction operation" }, { value: "ordinary", label: "Outside C.3.1" }],
          value: mission?.chiefs ? (mission.chiefs.length ? "covered" : "ordinary") : "" },
        { name: "chiefs", label: "Responsible and committed NODES (SAC included automatically)", type: "checkboxes", value: mission?.chiefs ?? [],
          options: NODES.filter((node) => !node.parent).map(({ id, title }) => ({ value: id, label: title })) },
        documentField("briefing", "Outside parties, actions, roles, risks, approvals and fallback", { value: mission?.briefing ?? "" })
      ],
      onChange: ({ coverage }, form) => showField(form, "chiefs", coverage === "covered"),
      run: (values) => {
        const chiefs = values.coverage === "covered" ? values.chiefs : [];
        if (values.coverage === "covered" && !chiefs?.length) throw new Error("Select the responsible NODE and all other committed NODES.");
        const listed = values.targets.map(({ name }) => name);
        const missing = listed.filter((name) => !wt().findTarget(name));
        if (missing.length) throw new Error(`No target file for ${missing.join(", ")}.`);
        return write("bridewell_mission_save", {
          p_id: mission?.id ?? null, p_title: values.title, p_objective: values.objective, p_briefing: values.briefing, p_district: values.district, p_location: values.location,
          p_starts: values.starts ? fromWorldInput(values.starts) : null, p_lead: values.lead || null, p_team: values.team, p_targets: [...new Set(listed.map((name) => wt().findTarget(name).id))],
          p_chiefs: chiefs, p_groups: values.groups.map(Number), p_case: idOrNull(values.case), p_seen: mission?.updated_at ?? null
        }, (id) => picker.select(id));
      }
    });
  }

  const openLog = (mission) => openForm(codedTitle(mission), {
    submitLabel: "Log update",
    fields: [entryField("Update", { required: true })],
    run: ({ text: entry }) => write("bridewell_mission_log", { p_id: mission.id, p_text: entry })
  });

  const openStatus = (mission) => openForm(codedTitle(mission), {
    submitLabel: "Change status",
    note: "Completing or aborting a mission needs a debrief: what happened and what the next team should know.",
    fields: [{ name: "status", label: "Status", type: "select", value: mission.status, options: options("mission_status").filter(({ value }) => value !== mission.status) }, entryField("Debrief or reason")],
    run: ({ status, text: entry }) => write("bridewell_mission_status", { p_id: mission.id, p_status: status, p_text: entry, p_seen: mission.updated_at })
  });

  const openAck = (mission) => openForm(codedTitle(mission), {
    submitLabel: "Acknowledge brief",
    note: text("bridewell.missions.ack"),
    fields: [entryField("Acknowledgment (optional)", { maxLength: 1000 })],
    run: ({ text: entry }) => write("bridewell_mission_ack", { p_id: mission.id, p_text: entry || null })
  });
  const acksOf = (mission) => (mission.notes ?? []).filter((note) => note.kind === ACK && note.details?.revision === mission.brief_revision);

  const openRemove = (mission) => openForm(codedTitle(mission), removalForm("mission", "Mission Planning", () => write("bridewell_mission_remove", { p_id: mission.id, p_seen: mission.updated_at })));

  function groupBlock(group) {
    return compose("section", "panel stack", compose("div", "stat-row", wt().groupTag(group, group.name, () => openGroup(group)), element("span", "data-label", plural(group.members.length, "member"))), listOr(group.locations, (rows) => locationsReadout(rows, codeOf), "No locations recorded."));
  }

  function steps(current) {
    const [end] = MISSION_ENDS;
    return options("mission_status").filter(({ value }) => !MISSION_ENDS.includes(value) || value === current || (value === end && !MISSION_ENDS.includes(current)));
  }

  function renderMission(mission) {
    detailEl.hidden = !mission;
    if (!mission) return;
    const item = mission.case_id && caseLink(mission.case_id);
    const ended = MISSION_ENDS.includes(mission.status);
    const log = (mission.notes ?? []).filter((note) => LOG_KINDS.has(note.kind)).map((note) => ({ ...note, title: codeOf("mission_log", note.kind).label, meta: note.details?.post, tone: note.kind === "UPDATE" ? undefined : "case" }));
    const notice = Boolean(mission.chiefs?.length);
    const acks = acksOf(mission);
    detailEl.replaceChildren(
      sheetHead(`${mission.code} // OPERATION ORDER`, mission.title, tagList([{ label: mission.statusOf.label, tone: mission.statusOf.tone }])),
      phases(steps(mission.status), mission.status),
      ...actionBar([...(mission.can_edit ? [["Edit", () => openPlan(mission)], ["Change status", () => openStatus(mission)], ["Remove", () => openRemove(mission)]] : []), ...(notice && !ended && mission.can_ack && can("bridewell.acknowledge") ? [["Acknowledge brief", () => openAck(mission)]] : [])]),
      documentSheet(
        rail("mission-orders", "orders", "stack case-rail",
          heading("ORDERS"),
          readout([
            { term: "Starts", description: mission.starts_at ? compose("span", "", startLabel(mission), element("small", "", getRelativeLabel(mission.starts_at))) : "Not set" },
            { term: "Where", description: placeOf(mission) },
            { term: "Lead", description: mission.lead_name ?? "Unassigned" },
            { term: "Team", description: mission.team.map(({ agent_name: name }) => agentLabel(name)).join(", ") || "—" },
            ...(item ? [{ term: "Case", description: caseLinkButton(item, openCase) }] : []),
            { term: "Planned by", description: agentLabel(mission.filer_name) },
            ...(notice ? [{ term: "Required for brief " + mission.brief_revision, description: ["SAC", ...mission.chiefs.map((node) => node.toUpperCase())].join(" · ") }, { term: "Acknowledged by", description: acks.map((note) => [note.author, note.details?.post].filter(Boolean).join(" · ")).join("; ") || "Not yet acknowledged", tone: acks.length ? undefined : "warning" }] : [])
          ], "readout readout-stack"),
          ...passage("OBJECTIVE", mission.objective),
          heading(`TARGETS (${formatCount(mission.targets.length)})`),
          listOr(mission.targets, (rows) => compose("div", "card-grid", ...rows.map((target) => targetCard(target, wt))), "No targets named."),
          heading("GROUPS"),
          listOr(mission.groups, (rows) => compose("div", "card-grid", ...rows.map(groupBlock)), "No groups named.")
        ),
        [
          documentBlock({ label: "BRIEFING", title: `${mission.code} briefing`, text: mission.briefing, empty: "No briefing written yet." }),
          mission.debrief && documentBlock({ label: "DEBRIEF", title: `${mission.code} debrief`, text: mission.debrief })
        ],
        [
          heading("MISSION LOG", mission.can_log && !ended && ["Log update", () => openLog(mission)]),
          timeline(log, "Nothing logged yet."),
          heading("ARRESTS"),
          notesList(mission.arrests.map((arrest) => ({ title: `${arrest.code} · ${arrest.target?.name ?? "Target"}`, text: excerpt(arrest.report?.narrative ?? "", 280), addedAt: arrest.trace_at, tone: "case", onOpen: () => goTo("arrests", arrest.key), openLabel: `Open ${arrest.code}` })), "No arrests linked. Link one from its arrest report."),
          historyBlock("MISSION HISTORY", (mission.notes ?? []).filter((note) => !LOG_KINDS.has(note.kind)))
        ]
      )
    );
  }

  const missionEntry = (mission) => codedPick({ title: mission.title, detail: `${startLabel(mission)} · ${mission.lead_name ?? "Unassigned"}`, code: mission.code, tone: mission.statusOf.tone });

  function render() {
    part(rootEl, "intro").textContent = text("bridewell.missions");
    addEl.hidden = !can("bridewell.view");
    const all = data().missions;
    const matches = textMatcher(searchEl.value);
    const shown = all.filter((mission) => matches([mission.code, mission.title, mission.objective, mission.briefing, mission.district, mission.location, mission.lead_name, ...mission.targets.map((target) => target.name), ...mission.groups.map((group) => group.name)]));
    const statuses = options("mission_status");
    countStrip(statuses.map(({ value, label }) => [label, all.filter((mission) => mission.status === value).length]), part(rootEl, "stats"));
    picker.drawList(listEl, {
      groups: groupByChoice(statuses.toSorted((a, b) => (b.value === ACTIVE) - (a.value === ACTIVE)), shown),
      entry: missionEntry,
      emptyText: noneShown("missions", all.length, "")
    });
  }

  function reveal(key) {
    searchEl.value = "";
    if (key?.plan) return void setTimeout(() => openPlan(null, { targets: [key.plan] }));
    picker.select(key);
  }

  searchEl.addEventListener("input", render);
  addEl.addEventListener("click", () => openPlan());

  return { render, reveal, focus: () => focusPressed(listEl), reset() { searchEl.value = ""; render(); } };
}
