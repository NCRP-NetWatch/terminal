import { createSectionSwitcher } from "../../ui/navigation.js";
import { sectionsOf } from "../../ui/dom.js";
import { writer } from "../../db.js";
import { NONE, codedTitle, personOptions, plural, toOptions } from "../../rules/format.js";
import { ARREST } from "../../rules/watchtower.js";
import { ACTIVE, arrestCode, arrestKey, missionCode, reportDue, wantedCode } from "../../rules/bridewell.js";
import { createMostWanted } from "./wanted.js";
import { createArrestReports } from "./arrests.js";
import { createMissions } from "./missions.js";
import { createCharges } from "./charges.js";
import { arrestNote, missionNote } from "./field.js";

const SECTIONS = [
  { id: "wanted", icon: "personnel", label: "MOST WANTED", capability: "bridewell.view" },
  { id: "missions", icon: "logistics", label: "MISSION PLANNING", capability: "bridewell.view" },
  { id: "traces", icon: "recorder", label: "ACCESS POINT TRACES", capability: "watchtower.record" },
  { id: "arrests", icon: "requests", label: "ARREST REPORTS", capability: "bridewell.view" },
  { id: "charges", icon: "instruction", label: "CHARGES", capability: "watchtower.record" }
];
const EMPTY = { wanted: [], arrests: [], missions: [], agents: [], charge_counts: {} };

export function createBridewellNode({ viewEl, subNavEl, dialog, rpc, can, clearance, text, peer, ensure, open, lists }) {
  const sections = sectionsOf(viewEl);
  const wt = () => peer("watchtower").intel;
  let raw = EMPTY;
  let data = { wanted: [], arrests: [], missions: [] };
  let loading;
  let loadId = 0;
  let recorder;

  const codeOf = (category, code) => wt().getCodes().of(category, code);
  const options = (category, keep) => wt().getCodes().list(category, keep);
  const choicesOf = (category) => wt().getCodes().all(category);

  function prepare() {
    const target = (id) => wt().findTargetById(id);
    const missions = raw.missions.map((row) => ({ ...row, code: missionCode(row.id), statusOf: codeOf("mission_status", row.status), targets: row.target_ids.map(target).filter(Boolean), groups: row.group_ids.map((id) => wt().groupById(id)).filter(Boolean) }));
    const arrests = raw.arrests.map((row) => ({ ...row, reports_since: raw.reports_since, key: arrestKey(row), code: row.report ? arrestCode(row.report.id) : "UNREPORTED", target: target(row.target_id), mission: row.report?.mission_id ? missions.find((mission) => mission.id === row.report.mission_id) : null }));
    const wanted = raw.wanted.map((row) => ({ ...row, code: wantedCode(row.id), target: target(row.target_id), priorityOf: codeOf("wanted_priority", row.priority), statusOf: row.status === ACTIVE ? { label: "Active", tone: "danger" } : codeOf("wanted_close", row.status), arrests: arrests.filter((arrest) => arrest.target_id === row.target_id) }));
    for (const mission of missions) mission.arrests = arrests.filter((arrest) => arrest.mission === mission);
    data = { wanted, arrests, missions };
  }

  async function fetchOwn() {
    if (!can("watchtower.record") && !can("bridewell.view")) return;
    const id = ++loadId;
    const next = await rpc("bridewell");
    if (id === loadId) raw = { ...EMPTY, ...next };
  }

  const refresh = () => loading ??= fetchOwn().finally(() => { loading = undefined; });
  const reload = () => peer("watchtower").load();
  const write = writer(rpc, reload);

  const caseOptions = () => [NONE, ...toOptions(wt().cases().filter((item) => item.status !== "CLOSED"), codedTitle)];
  const missionOptions = () => [NONE, ...toOptions(data.missions, codedTitle)];
  const agentOptions = (filter = () => true) => personOptions(raw.agents.filter(filter));
  const caseLink = (id) => wt().cases().find((item) => item.id === id);
  const openCase = (id) => wt().openCase(id);
  const openGroup = (group) => wt().openGroup(group);

  function reveal(section, key) {
    dialog.close();
    subs[section].reveal(key);
    open("bridewell", section);
    subs[section].focus();
  }

  const context = { dialog, can, clearance, text, lists, write, wt, data: () => data, raw: () => raw, codeOf, options, choicesOf, caseOptions, missionOptions, agentOptions, caseLink, openCase, openGroup, goTo: reveal };
  const subs = {
    wanted: createMostWanted({ ...context, rootEl: sections.wanted }),
    arrests: createArrestReports({ ...context, rootEl: sections.arrests }),
    missions: createMissions({ ...context, rootEl: sections.missions }),
    charges: createCharges({ ...context, rootEl: sections.charges })
  };
  const dueReports = () => data.arrests.filter((arrest) => reportDue(arrest));
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can, clearance,
    getCount: (id) => id === "arrests" ? dueReports().length : 0,
    onShow: (id) => id === "traces" ? recorder?.ensureRows() : subs[id]?.render()
  });

  function renderAll() {
    prepare();
    if (!viewEl.hidden) switcher.show(subNavEl);
  }

  function fieldRecord(row) {
    if (!can("bridewell.view")) return [];
    const wanted = data.wanted.filter((entry) => entry.target_id === row.id);
    const arrests = data.arrests.filter((arrest) => arrest.target_id === row.id);
    const missions = data.missions.filter((mission) => mission.target_ids.includes(row.id));
    const notes = [
      ...wanted.map((entry) => ({ title: `${entry.code} · Most Wanted · ${entry.priorityOf.label}`, text: entry.reason, meta: entry.statusOf.label, addedAt: entry.issued_at, tone: entry.status === ACTIVE ? "danger" : "log", onOpen: () => reveal("wanted", entry.id), openLabel: `Open ${entry.code}` })),
      ...arrests.map((arrest) => ({ ...arrestNote(arrest, reveal, `${arrest.code} · Arrest${arrest.minutes ? ` · ${plural(arrest.minutes, "minute")}` : ""}`), addedAt: arrest.trace_at })),
      ...missions.map((mission) => missionNote(mission, reveal))
    ];
    return notes.length ? [{ type: "notes", heading: "Field record (BRIDEWELL)", notes }] : [];
  }

  const followUp = (results) => {
    const arrests = results.filter((result) => result.sanction === ARREST).length;
    return arrests && can("bridewell.view") ? [`${plural(arrests, "arrest")} recorded. File the report under ARREST REPORTS so agents who were not there can follow it.`] : [];
  };

  return {
    connect() {
      wt().extend("target", { load: refresh, blocks: fieldRecord });
      wt().onChange(renderAll);
      recorder = wt().createRecorder(sections.traces, "bridewell.traces", "Submit traces", null, { initialRows: 1, followUp });
    },
    async load() {
      await Promise.all([ensure("watchtower"), refresh()]);
      renderAll();
    },
    count: () => refresh().then(prepare),
    reset() {
      loadId += 1;
      raw = EMPTY;
      data = { wanted: [], arrests: [], missions: [] };
      for (const sub of Object.values(subs)) sub.reset();
      switcher.reset();
    },
    pending: switcher.pending,
    show: (id) => switcher.show(subNavEl, id)
  };
}
