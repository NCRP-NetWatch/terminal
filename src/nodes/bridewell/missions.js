import { actionBar, blockHeading as heading, codedPick, compose, countStrip, element, kickerOf, listOr, part, phases, recordHead } from "../../ui/dom.js";
import { documentBlock, documentSheet, passage } from "../../ui/markdown.js";
import { documentField, excerpt } from "../../rules/markdown.js";
import { classificationField, readMark, recordMark } from "../../ui/classification.js";
import { createPicker, keepRecord } from "../../ui/navigation.js";
import { createComposer } from "../../ui/composer.js";
import { historyBlock, notesList, timeline } from "../../ui/dialog.js";
import { NODES } from "../../access.js";
import { recordRemoval, showField } from "../../ui/forms.js";
import { handover, lapsed } from "../../ui/responsibility.js";
import { fromWorldInputKeeping, getRelativeLabel, getWorldDateTimeLabel, toWorldInput } from "../../rules/dates.js";
import { agentLabel, codedTitle, formatCount, groupByChoice, noneShown, plural, textMatcher, toOptions } from "../../rules/format.js";
import { TARGET_FIELDS, entryField, noteField } from "../../rules/watchtower.js";
import { ACTIVE, MISSION_ENDS } from "../../rules/bridewell.js";
import { caseLinkButton, idOrNull, locationsReadout, placeOf, targetCard } from "./field.js";

const HELD = "HELD";
const APPROVAL = "APPROVAL";
const UNVERIFIED = "UNVERIFIED";
const REVIEWS = ["ACK", APPROVAL];
const LOG_KINDS = new Set(["UPDATE", "STATUS", ...REVIEWS]);
const coverageOf = (mission) => mission?.chiefs ? mission.approval ? "approval" : mission.chiefs.length ? "covered" : "ordinary" : "";

export function createMissions({ rootEl, dialog, can, text, getAccess, write, wt, data, codeOf, options, caseOptions, agentOptions, caseLink, openCase, openGroup, goTo, personnel }) {
  const searchEl = part(rootEl, "search");
  const addEl = part(rootEl, "add");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const openForm = dialog.formIn(kickerOf(rootEl));
  const composer = createComposer();
  const picker = createPicker({ keyOf: (mission) => mission.id, nameOf: (mission) => mission.code, onPick: renderMission });
  const canPlan = () => can("bridewell.view") && !can("oversight");
  const startLabel = (mission) => getWorldDateTimeLabel(mission.starts_at, "Not set");

  function subjectsOf(caseId) {
    const subjects = wt().readCase(Number(caseId))?.subjects.filter(({ involvement }) => involvement !== UNVERIFIED) ?? [];
    return { targets: subjects.map((subject) => subject.target_id && wt().findTargetById(subject.target_id)?.name).filter(Boolean), groups: subjects.filter((subject) => subject.group_id).map((subject) => String(subject.group_id)) };
  }

  function openPlan(mission, preset = {}) {
    const from = subjectsOf(preset.case);
    const names = mission?.targets.map((target) => target.name) ?? preset.targets ?? from.targets;
    const heldCase = String(mission?.case_id ?? preset.case ?? "");
    let followed = heldCase;
    openForm(mission ? codedTitle(mission) : "Plan mission", {
      submitLabel: mission ? "Save mission" : "Plan mission",
      note: text("bridewell.missions.plan"),
      fields: [
        { name: "title", label: "Mission", value: mission?.title ?? "", maxLength: 120, required: true, wide: true },
        { name: "starts", label: "Starts (Pacific)", type: "datetime-local", value: mission?.starts_at ? toWorldInput(mission.starts_at) : "" },
        ...(mission?.lead ? [] : [{ name: "lead", label: "Lead", type: "select", options: [{ value: "", label: "Myself" }, ...agentOptions((agent) => agent.can_lead)] }]),
        { name: "district", label: "District", value: mission?.district ?? "", maxLength: 80, list: "watchtowerDistrictSuggestions" },
        { name: "location", label: "Location", value: mission?.location ?? "", maxLength: 160 },
        { name: "case", label: "Case", type: "select", value: heldCase, options: caseOptions(heldCase) },
        noteField("Objective", { name: "objective", value: mission?.objective ?? "", required: true }),
        { name: "targets", label: "Targets", type: "rows", columns: [{ ...TARGET_FIELDS.name, label: "Target name" }], value: names.map((name) => ({ name })), addLabel: "Add target", maxRows: Infinity },
        { name: "groups", label: "Groups", type: "checkboxes", value: mission?.group_ids.map(String) ?? from.groups, options: toOptions(wt().groups(), (group) => group.name) },
        { name: "team", label: "Team", type: "checkboxes", value: mission?.team.map(({ user_id: id }) => id) ?? [], options: agentOptions() },
        { name: "coverage", label: "Authority", type: "select", required: true, wide: true, value: coverageOf(mission),
          options: [{ value: "", label: "Assess the operation" }, ...["ordinary", "covered", "approval"].map((value) => ({ value, label: text(`bridewell.missions.${value}`) }))] },
        { name: "chiefs", label: "NODES whose people or equipment it commits", type: "checkboxes", value: mission?.chiefs ?? [],
          options: NODES.filter((node) => !node.parent).map(({ id, title }) => ({ value: id, label: title })) },
        ...(mission ? [] : [classificationField("missions")]),
        documentField("briefing", "Plan, outside parties and risks", { value: mission?.briefing ?? "" })
      ],
      onChange({ coverage, case: id, targets, groups }, form) {
        showField(form, "chiefs", ["covered", "approval"].includes(coverage));
        if (id === followed) return;
        followed = id;
        const named = subjectsOf(id);
        if (!targets.length && named.targets.length) form.querySelector('[data-rows="targets"]').entries.reset(named.targets.map((name) => ({ name })));
        if (!groups.length) for (const box of form.querySelectorAll('[name="groups"]')) box.checked = named.groups.includes(box.value);
      },
      run: (values) => {
        if (values.coverage === "covered" && !values.chiefs.length) throw new Error("Choose the NODES it commits.");
        const listed = values.targets.map(({ name }) => name);
        const missing = listed.filter((name) => !wt().findTarget(name));
        if (missing.length) throw new Error(`No target file for ${missing.join(", ")}.`);
        return write("bridewell_mission_save", {
          p_id: mission?.id ?? null, p_title: values.title, p_objective: values.objective, p_briefing: values.briefing, p_district: values.district, p_location: values.location,
          p_starts: fromWorldInputKeeping(values.starts, mission?.starts_at), p_lead: values.lead || mission?.lead || null, p_team: values.team, p_targets: [...new Set(listed.map((name) => wt().findTarget(name).id))],
          p_chiefs: values.coverage === "ordinary" ? [] : values.chiefs, p_approval: values.coverage === "approval", p_groups: values.groups.map(Number), p_case: idOrNull(values.case), p_classification: readMark(values.classification) ?? null, p_seen: mission?.updated_at ?? null
        }, (id) => picker.select(id));
      }
    });
  }

  const openStatus = (mission) => openForm(codedTitle(mission), {
    submitLabel: "Change status",
    note: "A mission completed or aborted requires a debrief: what was achieved, what went wrong and what remains to be done (SOP D.7.3).",
    fields: [{ name: "status", label: "Status", type: "select", value: mission.status, options: options("mission_status").filter(({ value }) => ![mission.status, HELD].includes(value) && (mission.status !== HELD || mission.can_hold || value === "ABORTED")) }, entryField("Debrief or reason")],
    run: ({ status, text: entry }) => write("bridewell_mission_status", { p_id: mission.id, p_status: status, p_text: entry, p_seen: mission.updated_at })
  });

  const openHold = (mission) => openForm(codedTitle(mission), {
    submitLabel: "Place on hold",
    note: text("bridewell.missions.hold"),
    fields: [entryField("Reason", { required: true })],
    run: ({ text: entry }) => write("bridewell_mission_status", { p_id: mission.id, p_status: HELD, p_text: entry, p_seen: mission.updated_at })
  });

  const reviewLabel = (mission) => mission.review === APPROVAL ? "Approve operation" : "Mark brief reviewed";
  const openReview = (mission) => openForm(codedTitle(mission), {
    submitLabel: reviewLabel(mission),
    note: text(mission.review === APPROVAL ? "bridewell.missions.approve" : "bridewell.missions.ack"),
    fields: [entryField(mission.review === APPROVAL ? "Conditions" : "Comment", { maxLength: 1000 })],
    run: ({ text: entry }) => write("bridewell_mission_ack", { p_id: mission.id, p_text: entry || null })
  });
  const reviewsOf = (mission, kinds) => (mission.notes ?? []).filter((note) => kinds.includes(note.kind) && note.details?.revision === mission.brief_revision);
  const reviewers = (notes, empty) => notes.map((note) => [note.author, note.details?.post].filter(Boolean).join(" · ")).join("; ") || empty;

  const openRemove = (mission) => openForm(codedTitle(mission), recordRemoval("mission", mission, "mission", { text, write }));

  const responsibility = (mission) => ({ type: "missions", id: mission.id, seen: mission.updated_at, title: codedTitle(mission), holder: mission.lead, userId: getAccess().userId, options: agentOptions((agent) => agent.can_lead) });

  function groupBlock(group) {
    return compose("section", "panel stack", compose("div", "stat-row", wt().groupTag(group, group.name, () => openGroup(group)), element("span", "data-label", plural(group.members.length, "member"))), listOr(group.locations, (rows) => locationsReadout(rows, codeOf), "No locations recorded."));
  }

  function steps(current) {
    const [end] = MISSION_ENDS;
    return options("mission_status").filter(({ value }) => (value !== HELD && !MISSION_ENDS.includes(value)) || value === current || (value === end && !MISSION_ENDS.includes(current)));
  }

  function renderMission(mission) {
    detailEl.hidden = !mission;
    if (!mission) return;
    const item = mission.case_id && caseLink(mission.case_id);
    const ended = MISSION_ENDS.includes(mission.status);
    const log = (mission.notes ?? []).filter((note) => LOG_KINDS.has(note.kind)).map((note) => ({ ...note, title: codeOf("mission_log", note.kind).label, meta: note.details?.post, tone: note.kind === "UPDATE" ? undefined : "case" }));
    const notified = mission.chiefs ?? [];
    detailEl.replaceChildren(
      recordHead({ icon: "bridewell", kicker: "BRIDEWELL // OPERATION ORDER", title: mission.title, code: mission.code, mark: mission.statusOf }),
      phases(steps(mission.status), mission.status),
      ...actionBar([
        ...(mission.can_edit ? [["Edit", () => openPlan(mission)]] : []),
        ...(mission.can_edit || (mission.status === HELD && mission.can_hold) ? [["Change status", () => openStatus(mission)]] : []),
        ...(mission.can_assign ? [["Change lead", () => openForm(codedTitle(mission), handover(responsibility(mission), { text, write }))]] : []),
        ...(mission.review ? [[reviewLabel(mission), () => openReview(mission)]] : []),
        ...(mission.can_hold && mission.status !== HELD ? [["Place on hold", () => openHold(mission)]] : []),
        ...(mission.can_remove ? [["Remove", () => openRemove(mission)]] : [])
      ]),
      documentSheet({
        key: "mission-orders",
        label: "ORDERS",
        facts: [
          { term: "Starts", description: mission.starts_at ? compose("span", "", startLabel(mission), element("small", "", getRelativeLabel(mission.starts_at))) : "Not set" },
          { term: "Where", description: placeOf(mission) },
          { term: "Lead", description: compose("span", "", personnel.link(mission.lead, mission.lead_name, mission.lead_name ?? "Unassigned"), lapsed(mission, text)), tone: mission.lead_lapsed ? "warning" : undefined },
          { term: "Team", description: personnel.links(mission.team) },
          { term: "Classification", description: recordMark("missions", mission, mission.code, (args) => write("reclassify", args)) },
          ...(item ? [{ term: "Case", description: caseLinkButton(item, openCase) }] : []),
          { term: "Planned by", description: agentLabel(mission.filer_name) },
          ...(notified.length ? [{ term: "Notice to", description: notified.map((node) => node.toUpperCase()).join(" · ") }] : []),
          ...(mission.approval || notified.length ? [{ term: "Reviewed by", description: reviewers(reviewsOf(mission, REVIEWS), "Not yet reviewed") }] : []),
          ...(mission.approval ? [{ term: "Approval", description: reviewers(reviewsOf(mission, [APPROVAL]), "Needed before deployment"), tone: mission.approved ? undefined : "warning" }] : [])
        ],
        more: [
          heading(`TARGETS (${formatCount(mission.targets.length)})`),
          listOr(mission.targets, (rows) => compose("div", "card-grid", ...rows.map((target) => targetCard(target, wt))), "No targets named."),
          heading("GROUPS"),
          listOr(mission.groups, (rows) => compose("div", "card-grid", ...rows.map(groupBlock)), "No groups named.")
        ],
        main: [
          documentBlock({ label: "BRIEFING", title: `${mission.code} briefing`, text: mission.briefing, empty: "No briefing recorded." }),
          ...passage("OBJECTIVE", mission.objective),
          mission.debrief && documentBlock({ label: "DEBRIEF", title: `${mission.code} debrief`, text: mission.debrief })
        ],
        side: [
          heading("MISSION LOG"),
          mission.can_log && !ended && composer.draw({ key: mission.id, placeholder: `Log an update on ${mission.code}`, actions: [["Log update", (entry, clear) => write("bridewell_mission_log", { p_id: mission.id, p_text: entry }, clear)]] }),
          timeline(log, "Nothing logged yet."),
          heading("ARRESTS"),
          notesList(mission.arrests.map((arrest) => ({ title: `${arrest.code} · ${arrest.target?.name ?? "Target"}`, text: excerpt(arrest.report?.narrative ?? "", 280), addedAt: arrest.trace_at, tone: "case", onOpen: () => goTo("arrests", arrest.key), openLabel: `Open ${arrest.code}` })), "No arrests linked. Link one from its arrest report."),
          historyBlock("MISSION HISTORY", (mission.notes ?? []).filter((note) => !LOG_KINDS.has(note.kind)))
        ]
      })
    );
  }

  const missionEntry = (mission) => codedPick({ title: mission.title, detail: `${startLabel(mission)} · ${mission.lead_name ?? "Unassigned"}`, code: mission.code, tone: mission.statusOf.tone });

  function render() {
    addEl.hidden = !canPlan();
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

  keepRecord(rootEl, picker, (key) => {
    searchEl.value = "";
    picker.select(key);
  });

  searchEl.addEventListener("input", render);
  addEl.addEventListener("click", () => openPlan());

  return { render, canPlan, plan: (preset) => openPlan(null, preset), responsibilities: (id) => data().missions.filter((mission) => mission.lead === id && mission.can_assign).map(responsibility), reset() { searchEl.value = ""; composer.reset(); render(); } };
}
