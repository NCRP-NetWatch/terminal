import { createSectionSwitcher } from "../../ui/navigation.js";
import { button, compose, sectionsOf } from "../../ui/dom.js";
import { notesList } from "../../ui/dialog.js";
import { missionNode } from "../../ui/projected.js";
import { writer } from "../../db.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { NONE, codedTitle, personOptions, plural, toOptions } from "../../rules/format.js";
import { CASE_STATUS, caseChoices } from "../../rules/cases.js";
import { ACTIVE, MISSION_ENDS, arrestCode, arrestKey, missionCode, wantedCode } from "../../rules/bridewell.js";
import { createMostWanted } from "./wanted.js";
import { createArrestReports } from "./arrests.js";
import { createMissions } from "./missions.js";
import { createCharges } from "./charges.js";
import { arrestNote, missionNote } from "./field.js";

const SECTIONS = [
  { id: "wanted", icon: "personnel", label: "MOST WANTED", capability: "bridewell.view", starts: [["Add to Most Wanted", "bridewell.wanted", "add"]] },
  { id: "missions", icon: "logistics", label: "MISSION PLANNING", marked: true, capability: "bridewell.view", starts: [["Plan mission", "bridewell.view", "add"]] },
  { id: "arrests", icon: "requests", label: "ARREST REPORTS", capability: "bridewell.view" },
  { id: "charges", icon: "instruction", label: "CHARGES", capability: "watchtower.record" }
];
const EMPTY = { wanted: [], arrests: [], missions: [], agents: [], charge_counts: {} };

export function createBridewellNode({ viewEl, dialog, files, rpc, getAccess, can, sees, clearance, text, peer, ensure, pendingIn, openRecord, lists, images, history, personnel }) {
  const sections = sectionsOf(viewEl);
  const wt = () => peer("watchtower").intel;
  let raw = EMPTY;
  let data = { wanted: [], arrests: [], missions: [] };
  let loadId = 0;

  const codeOf = (category, code) => wt().getCodes().of(category, code);
  const options = (category, keep) => wt().getCodes().list(category, keep);
  const choicesOf = (category) => wt().getCodes().all(category);

  function prepare() {
    const target = (id) => wt().findTargetById(id);
    const missions = raw.missions.map((row) => ({ ...row, code: missionCode(row.id), statusOf: codeOf("mission_status", row.status), targets: row.target_ids.map(target).filter(Boolean), groups: row.group_ids.map((id) => wt().groupById(id)).filter(Boolean) }));
    const arrests = raw.arrests.map((row) => ({ ...row, key: arrestKey(row), code: row.report ? arrestCode(row.report.id) : "No report", target: target(row.target_id), mission: row.report?.mission_id ? missions.find((mission) => mission.id === row.report.mission_id) : null }));
    const wanted = raw.wanted.map((row) => ({ ...row, code: wantedCode(row.id), target: target(row.target_id), priorityOf: codeOf("wanted_priority", row.priority), statusOf: row.status === ACTIVE ? { label: "Active", tone: "danger" } : codeOf("wanted_close", row.status), arrests: arrests.filter((arrest) => arrest.target_id === row.target_id) }));
    for (const mission of missions) mission.arrests = arrests.filter((arrest) => arrest.mission === mission);
    data = { wanted, arrests, missions };
  }

  async function refresh() {
    if (!sees("watchtower.record") && !can("bridewell.view")) return;
    const id = ++loadId;
    const next = await rpc("bridewell");
    if (id === loadId) raw = { ...EMPTY, ...next };
  }

  const reload = () => peer("watchtower").load();
  const write = writer(rpc, reload);

  const caseOptions = (held) => caseChoices(wt().cases().filter((item) => item.status !== "CLOSED"), held, wt().findCase);
  const missionOptions = () => [NONE, ...toOptions(data.missions, codedTitle)];
  const agentOptions = (filter = () => true) => personOptions(raw.agents.filter(filter));
  const caseLink = (id) => wt().findCase(id);
  const openCase = (id) => wt().openCase(id);
  const openGroup = (group) => wt().openGroup(group);

  const reveal = (section, key) => openRecord(key, "bridewell", section);

  const planAction = (preset) => subs.missions.canPlan() ? [["Plan mission", () => subs.missions.plan(preset)]] : [];

  const context = { dialog, getAccess, files, images, personnel, history, can, sees, clearance, text, lists, write, wt, data: () => data, raw: () => raw, codeOf, options, choicesOf, caseOptions, missionOptions, agentOptions, caseLink, openCase, openGroup, goTo: reveal, planAction, submitEvidence: (preset) => peer("depot").evidenceAction(preset) };
  const subs = {
    wanted: createMostWanted({ ...context, rootEl: sections.wanted }),
    arrests: createArrestReports({ ...context, rootEl: sections.arrests }),
    missions: createMissions({ ...context, rootEl: sections.missions }),
    charges: createCharges({ ...context, rootEl: sections.charges })
  };
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can: sees, clearance,
    pendingIn: () => pendingIn("bridewell"),
    onShow: (id) => subs[id]?.render()
  });

  function renderAll() {
    prepare();
    if (!viewEl.hidden) switcher.show();
  }

  function fieldNotes(holds) {
    const { wanted, arrests, missions } = Object.fromEntries(Object.entries(data).map(([kind, rows]) => [kind, rows.filter(holds[kind])]));
    return [
      ...wanted.map((entry) => ({ title: `${entry.code} · Most Wanted · ${entry.priorityOf.label}`, text: entry.reason, meta: entry.statusOf.label, addedAt: entry.issued_at, tone: entry.status === ACTIVE ? "danger" : "log", onOpen: () => void subs.wanted.openProfile(entry.id), openLabel: `Open ${entry.code}` })),
      ...arrests.map((arrest) => ({ ...arrestNote(arrest, reveal, `${arrest.code} · Arrest${arrest.minutes ? ` · ${plural(arrest.minutes, "minute")}` : ""}`), addedAt: arrest.trace_at })),
      ...missions.map((mission) => missionNote(mission, reveal))
    ];
  }

  function fieldRecord(row) {
    if (!can("bridewell.view")) return [];
    const named = (record) => record.target_id === row.id;
    const notes = fieldNotes({ wanted: named, arrests: named, missions: (mission) => mission.target_ids.includes(row.id) });
    return notes.length ? [{ type: "notes", heading: "Field record (BRIDEWELL)", notes }] : [];
  }

  const targetActions = (row) => row.serving ? [] : [
    ...planAction({ targets: [row.name] }),
    ...(subs.wanted.canManage() && !data.wanted.some((entry) => entry.target_id === row.id && entry.status === ACTIVE) ? [["Add to Most Wanted", () => subs.wanted.add({ name: row.name })]] : [])
  ];

  function caseTabs(item) {
    if (!can("bridewell.view")) return [];
    const onCase = (record) => record.case_id === item.id;
    const notes = fieldNotes({ wanted: (entry) => onCase(entry) && entry.target, arrests: (arrest) => arrest.report && onCase(arrest.report), missions: onCase });
    const actions = item.status === CASE_STATUS.OPEN ? planAction({ case: item.id }) : [];
    return [{ id: "operations", label: "Operations", count: notes.length, draw: () => [
      actions.length > 0 && compose("div", "button-row", ...actions.map(([label, run]) => button(label, run))),
      notesList(notes, "No mission, arrest, or Most Wanted entry on this case.")
    ] }];
  }

  function caseConnections(item) {
    const missions = can("bridewell.view") ? data.missions.filter((mission) => mission.case_id === item.id) : [];
    return missions.length ? [{ id: "operations", label: "Operations", nodes: missions.map((mission) => missionNode(mission, { open: () => reveal("missions", mission.id) })), links: (id) => missions.map((mission) => ({ from: id, to: `mission-${mission.id}`, kind: "sequence", words: ["Missions", "Follows from"] })) }] : [];
  }

  const assignments = (id) => can("bridewell.view") ? [{
    heading: "MISSIONS",
    notes: data.missions.filter((mission) => !MISSION_ENDS.includes(mission.status) && (mission.lead === id || mission.team.some((member) => member.user_id === id))).map((mission) => ({ ...missionNote(mission, reveal), text: "", meta: [mission.lead === id ? "Mission lead" : "Mission team", mission.statusOf.label].join(" · ") })),
    open: subs.missions.responsibilities(id)
  }] : [];

  return {
    field: () => can("bridewell.view") ? data : EMPTY,
    assignments,
    connect() {
      wt().extend("target", { load: refresh, blocks: fieldRecord, actions: targetActions });
      wt().extend("case", { tabs: caseTabs, connections: caseConnections });
      wt().extend("trace", { actions: subs.arrests.actionsFor });
      wt().onChange(renderAll);
    },
    async load() {
      await Promise.all([ensure("watchtower"), refresh(), images.load().catch(console.error)]);
      renderAll();
    },
    reset() {
      loadId += 1;
      raw = EMPTY;
      data = { wanted: [], arrests: [], missions: [] };
      for (const sub of Object.values(subs)) sub.reset();
      switcher.reset();
    },
    nav: switcher,
    finds: [
      { label: "Missions", capability: "bridewell.view", list: () => data.missions.map((mission) => ({ title: mission.title, code: mission.code, detail: [mission.statusOf.label, mission.lead_name].filter(Boolean).join(" · "), tone: mission.statusOf.tone, words: [...mission.targets, ...mission.groups].map(({ name }) => name), open: () => reveal("missions", mission.id) })) },
      { label: "Arrests", capability: "bridewell.view", list: () => data.arrests.map((arrest) => ({ title: arrest.target?.name ?? "Target", code: arrest.report ? arrest.code : "ARREST", detail: getWorldDateLabel(arrest.trace_at), open: () => reveal("arrests", arrest.key) })) },
      { label: "Most Wanted", capability: "bridewell.view", list: () => data.wanted.filter((entry) => entry.target).map((entry) => ({ title: entry.target.name, code: entry.code, detail: [entry.statusOf.label, entry.priorityOf.label].join(" · "), tone: entry.statusOf.tone, open: () => subs.wanted.openProfile(entry.id) })) }
    ]
  };
}
