import { plural, toOptions } from "../../rules/format.js";
import { agreementTitle } from "../../rules/agreements.js";
import { createSectionSwitcher } from "../../ui/navigation.js";
import { fillDatalist, keyList, part, sectionsOf, tag } from "../../ui/dom.js";
import { rowsIf, unwrap, writer } from "../../db.js";
import { ARREST, NOTE_KINDS, createChargeBook, createCodeBook, createStatusRegistry, prepareTargets } from "../../rules/watchtower.js";
import { createCodex, loadCodex } from "../../rules/codex.js";
import { createTraceRecorder } from "./recorder.js";
import { fileLink, traceOptions } from "./case-file.js";
import { createWatchtowerDatabase } from "./database.js";
import { groupTag } from "./groups.js";
import { createCyberintel } from "./cyberintel.js";
import { createCases } from "./cases.js";
import { createWellhouse } from "../wellhouse/index.js";

const SECTIONS = [
  { id: "recorder", icon: "recorder", label: "TRACE RECORDER", capability: "watchtower.record" },
  { id: "database", icon: "database", label: "TRACE DATABASE", capability: "watchtower.view" },
  { id: "groups", icon: "groups", label: "CYBERINTELLIGENCE", capability: "watchtower.view" },
  { id: "cases", icon: "documents", label: "CASES", capability: "watchtower.refer" }
];
const CHARGE_COLUMNS = "code, label, tone, description, method, value_key, value_min, value_max, reason_required, sort_order, retired_at";

export function createWatchtowerNode({ paperwork, viewEl, subNavEl, subnodeNavEl, subnodes, dialog, getSupabaseClient, rpc, getAccess, can, clearance, text, open, lists, images, personnel }) {
  const sections = sectionsOf(viewEl);
  const suggestionLists = {
    name: part(viewEl, "name-suggestions"),
    affiliation: part(viewEl, "affiliation-suggestions")
  };
  const groupSuggestions = part(viewEl, "group-suggestions");
  const listeners = new Set();
  const extensions = { target: [], group: [] };
  let loadId = 0;
  let statuses = createStatusRegistry();
  let codes = createCodeBook();
  let charges = createChargeBook();
  let codex = createCodex();
  let inner;
  const getStatuses = () => statuses;
  const getCodes = () => codes;
  const getCharges = () => charges;
  const getCodex = () => codex;
  const extraBlocks = (kind) => (item) => extensions[kind].flatMap((extension) => extension.blocks(item) ?? []);
  let protective = [];
  const agreements = () => protective;
  const renderStatusKey = (list) => keyList(list, statuses.active.map((status) => ({ term: tag({ label: status.code, tone: status.tone, ...(lists.can("statuses") && { onClick: () => void lists.edit("statuses", status.code), ariaLabel: `Edit ${status.code}` }) }), description: status.description })));

  async function load() {
    const id = ++loadId;
    const deep = can("node.wellhouse");
    const [[chargeRows, statusRows, codeRows, rows, groups, breachRows, agentRows, items, daemonRows, nextCodex, caseData]] = await Promise.all([Promise.all([
      ...[["bridewell_charges", CHARGE_COLUMNS], ["watchtower_statuses", "*"], ["watchtower_codes", "category, code, label, tone, sort_order, retired_at"]]
        .map(([name, columns]) => rowsIf(can("watchtower.view") || can("watchtower.record"), () => unwrap(getSupabaseClient().from(name).select(columns)))),
      ...["watchtower_targets", "watchtower_groups"].map((name) => rowsIf(can("watchtower.view"), () => rpc(name))),
      ...["watchtower_breaches", "watchtower_agents"].map((name) => rowsIf(deep && can("watchtower.record"), () => rpc(name))),
      ...["armory_items", "armory_daemons"].map((name) => rowsIf(deep && can("armory.view"), () => rpc(name))),
      loadCodex(rpc, can("codex.view")),
      can("watchtower.refer") ? rpc("watchtower_cases") : null
    ]), images.load().catch(console.error), ...Object.values(extensions).flat().map((extension) => extension.load?.().catch(console.error))]);
    if (id !== loadId) return;
    codes = createCodeBook(codeRows);
    charges = createChargeBook(chargeRows);
    codex = nextCodex;
    statuses = createStatusRegistry(statusRows);
    const targets = prepareTargets(rows, codes);
    intel.setData(groups, targets);
    fillDatalist(groupSuggestions, intel.names());
    database.setData(targets, { affiliation: intel.names() });
    protective = toOptions(caseData?.agreements ?? [], agreementTitle);
    const caseLoad = cases.setData(caseData);
    intel.refresh();
    wellhouse.setData({ breachRows, agentRows, items, daemonRows });
    recorder.refresh();
    for (const listener of listeners) listener();
    await caseLoad;
  }

  const write = (name, ...args) => writer(rpc, () => can("forms.use") && ["reclassify", "watchtower_merge_targets", "watchtower_case_status", "watchtower_case_save", "watchtower_case_remove"].includes(name)
    ? Promise.all([load(), paperwork.load()]) : load())(name, ...args);

  function origin() {
    if (viewEl.hidden) return;
    if (switcher.active === "database") return { label: "Trace Database", open: () => open("watchtower", "database") };
    const key = switcher.active === "cases" && cases.shown();
    return key ? { label: key, open: () => { cases.select(key); open("watchtower", "cases"); } } : undefined;
  }
  function reveal(id, show) {
    const from = origin();
    dialog.close();
    show(from);
    open("watchtower", id);
  }
  const openGroup = (group) => reveal("groups", (from) => intel.openGroup(group, from));
  const openProfile = (record) => reveal("groups", (from) => intel.openPerson(record, from));
  function openCase(id, from) {
    reveal("cases", () => cases.reveal(id, from && { ...from, open: () => open("watchtower", "groups") }));
    scrollTo({ top: 0, behavior: "instant" });
    cases.focus();
  }

  const updateTarget = (row, values) => write("watchtower_update_runner", {
    p_trace_id: row.id,
    p_name: values.name,
    p_affiliation: values.affiliation,
    p_status: values.status,
    p_role: values.role,
    ...(values.reason && { p_reason: values.reason }),
    ...(statuses.get(values.status)?.requires_agreement && { p_agreement: values.agreement ? Number(values.agreement) : null }),
    ...(values.traces === undefined || Number(values.traces) === row.traces ? {} : { p_traces: Number(values.traces) })
  });

  const addTargetNote = (row, text, kind, details) => write("watchtower_add_note", { p_trace_id: row.id, p_text: text, p_kind: kind, p_details: details });

  async function submitTraceBatch(entries) {
    if (!can("watchtower.record")) throw new Error("Your rank cannot record traces.");
    let results = [];
    const notice = await write("watchtower_record_traces", { p_entries: entries }, (rows) => { results = rows ?? []; });
    return { results, notice: notice ?? "The trace database is up to date." };
  }

  const database = createWatchtowerDatabase({
    rootEl: sections.database,
    dialog,
    suggestionLists, text,
    getStatuses,
    getCodes,
    getCharges,
    can,
    clearance,
    personnel,
    extraBlocks: (row) => [
      ...extraBlocks("target")(row),
      ...(row.traceNotes.length && can("watchtower.note") ? [{ type: "content", content: paperwork.contextBar("trace", row.id, row.name, { traces: traceOptions(row) }) }] : [])
    ],
    agreements,
    findGroup: (affiliation) => intel.groupFor(affiliation),
    onOpenGroup: openGroup,
    onAddNote: addTargetNote,
    onUpdateTarget: updateTarget,
    onMergeTargets: (row, duplicate) => write("watchtower_merge_targets", { p_keep_id: row.id, p_merge_id: duplicate.id }),
    onRefer: (row, values) => write("watchtower_case_refer", { p_target: row.id, p_trace_at: values.trace || null, p_grounds: values.grounds, p_text: values.text }),
    images,
    casesFor: (row) => cases.forTarget(row.id),
    onOpenCase: openCase,
    onOpenProfile: openProfile
  });
  const intel = createCyberintel({
    images,
    rootEl: sections.groups,
    dialog,
    can,
    text,
    getAccess,
    getStatuses,
    getCodes,
    findTarget: database.findByName,
    findTargetById: database.findById,
    fileContext: database.fileContext,
    wantedOf: database.wantedOf,
    updateTarget,
    addTargetNote: (row, text, details) => addTargetNote(row, text, NOTE_KINDS.NOTE, details),
    write,
    getCases: () => cases.all(),
    openCase,
    personnel,
    groupBlocks: extraBlocks("group")
  });
  const cases = createCases({
    paperwork,
    rootEl: sections.cases,
    dialog,
    images,
    can,
    clearance,
    text,
    getAccess,
    findTargetById: database.findById,
    findGroupById: intel.byId,
    openTarget: database.openTarget,
    openGroup,
    write
  });
  const followUp = (results) => {
    const arrests = results.filter((result) => result.sanction === ARREST).length;
    return arrests && can("bridewell.view") ? [`${plural(arrests, "arrest")} recorded. File an arrest report in BRIDEWELL as well if lethal force was used, someone was hurt or a case depends on it.`] : [];
  };
  const recorder = createTraceRecorder({ rootEl: sections.recorder, intro: "watchtower.recorder", submitLabel: "Submit traces", followUp, text, images, getCodes, getCharges, renderStatusKey, findRecord: database.findByName, recentTraces: database.traces, linkOf: (record) => can("watchtower.file") ? fileLink(record, database.openTarget) : {}, getStatuses, getCodex, canLookup: () => can("watchtower.view"), canReview: () => can("watchtower.file"), onSubmitTraceBatch: submitTraceBatch });
  const wellhouse = createWellhouse({ rootEl: sections.wellhouse, navEl: subnodeNavEl, dialog, rpc, getAccess, can, clearance, text, getCodes, getCodex, getCases: () => cases.all(), openCase, write, reload: load });
  const switcher = createSectionSwitcher({
    sections,
    items: [...SECTIONS, ...subnodes],
    can, clearance,
    getCount: (id) => id === "cases" && can("watchtower.investigate") ? cases.awaiting() : 0,
    onShow: (id) => {
      if (id === "wellhouse") return wellhouse.show(inner);
      wellhouse.hide();
      ({ cases: cases.render, groups: intel.render, recorder: recorder.ensureRows })[id]?.();
    }
  });
  const show = (id, section) => {
    inner = section;
    switcher.show(subNavEl, id);
  };

  return {
    load,
    count: () => rpc("home_pending"),
    reset() {
      loadId += 1;
      statuses = createStatusRegistry();
      codes = createCodeBook();
      charges = createChargeBook();
      codex = createCodex();
      database.setData([], {}, true);
      intel.reset();
      groupSuggestions.replaceChildren();
      protective = [];
      cases.reset();
      recorder.clear();
      wellhouse.reset();
      switcher.reset();
    },
    pending: switcher.pending,
    subnodes: { wellhouse: { pending: wellhouse.pending } },
    show,
    hide: wellhouse.hide,
    intel: {
      getStatuses,
      getCodes,
      getCharges,
      renderStatusKey,
      groupTag,
      findTarget: database.findByName,
      findTargetById: database.findById,
      openTarget: database.openTarget,
      groupLink: database.groupLink,
      wantedOf: database.wantedOf,
      groups: () => intel.all(),
      groupFor: (name) => intel.groupFor(name),
      groupById: (id) => intel.byId(id),
      cases: () => cases.all(),
      openCase,
      openGroup,
      extend: (kind, extension) => extensions[kind].push(extension),
      onChange: (listener) => listeners.add(listener)
    }
  };
}
