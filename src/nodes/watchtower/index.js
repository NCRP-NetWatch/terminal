import { createSectionSwitcher } from "../../ui/navigation.js";
import { keyList, part, sectionsOf, tag } from "../../ui/dom.js";
import { rowsIf, unwrap, writer } from "../../db.js";
import { createChargeBook, createCodeBook, createStatusRegistry, prepareTargets } from "../../rules/watchtower.js";
import { createCodex, loadCodex } from "../../rules/codex.js";
import { TONES } from "../../rules/format.js";
import { createTraceRecorder } from "./recorder.js";
import { createWatchtowerDatabase } from "./database.js";
import { createCyberintel, groupTag } from "./groups.js";
import { createCases } from "./cases.js";
import { createWellhouse } from "../wellhouse/index.js";

const SECTIONS = [
  { id: "database", icon: "database", label: "TRACE DATABASE", capability: "watchtower.view" },
  { id: "groups", icon: "groups", label: "CYBERINTELLIGENCE", capability: "watchtower.view" },
  { id: "cases", icon: "documents", label: "CASES", capability: "watchtower.note" }
];
const CHARGE_COLUMNS = "code, label, tone, description, method, value_key, value_min, value_max, reason_required, sort_order";

export function createWatchtowerNode({ viewEl, subNavEl, subnodeNavEl, subnodes, dialog, getSupabaseClient, rpc, getAccess, can, clearance, text, open }) {
  const sections = sectionsOf(viewEl);
  const suggestionLists = {
    name: part(viewEl, "name-suggestions"),
    affiliation: part(viewEl, "affiliation-suggestions")
  };
  const recorders = new Set();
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
  const canControl = () => can("watchtower.control");
  const extraBlocks = (kind) => (item) => extensions[kind].flatMap((extension) => extension.blocks(item) ?? []);
  const renderStatusKey = (list) => keyList(list, statuses.list.map((status) => ({ term: tag({ label: status.code, tone: status.tone, ...(canControl() && { onClick: () => openStatus(status), ariaLabel: `Edit ${status.code}` }) }), description: status.description })));

  const openStatus = ({ code, description, notice, tone }) => dialog.formIn("WATCHTOWER // STATUS KEY")(code, {
    submitLabel: "Save status",
    note: "Changes what every target with this status shows.",
    fields: [
      { name: "description", label: "Description", type: "textarea", rows: 4, maxLength: 600, value: description, required: true },
      { name: "notice", label: "Notice shown when recording a trace", maxLength: 120, value: notice ?? "" },
      { name: "tone", label: "Color", type: "select", value: tone, options: TONES }
    ],
    run: (values) => write("watchtower_status_update", { p_code: code, p_description: values.description, p_notice: values.notice, p_tone: values.tone })
  });

  async function load() {
    const id = ++loadId;
    const deep = can("node.wellhouse");
    const [[chargeRows, statusRows, codeRows, rows, groups, breachRows, agentRows, items, daemonRows, nextCodex, caseData]] = await Promise.all([Promise.all([
      ...[["bridewell_charges", CHARGE_COLUMNS], ["watchtower_statuses", "code, tone, description, notice, sort_order, is_default"], ["watchtower_codes", "category, code, label, tone, sort_order"]]
        .map(([name, columns]) => rowsIf(can("watchtower.view") || can("watchtower.record"), () => unwrap(getSupabaseClient().from(name).select(columns)))),
      ...["watchtower_targets", "watchtower_groups"].map((name) => rowsIf(can("watchtower.view"), () => rpc(name))),
      ...["watchtower_breaches", "watchtower_agents"].map((name) => rowsIf(deep && can("watchtower.record"), () => rpc(name))),
      ...["armory_items", "armory_daemons"].map((name) => rowsIf(deep && can("armory.view"), () => rpc(name))),
      loadCodex(rpc, can("codex.view")),
      can("watchtower.note") ? rpc("watchtower_cases") : null
    ]), ...Object.values(extensions).flat().map((extension) => extension.load?.().catch(console.error))]);
    if (id !== loadId) return;
    codes = createCodeBook(codeRows);
    charges = createChargeBook(chargeRows);
    codex = nextCodex;
    statuses = createStatusRegistry(statusRows);
    const targets = prepareTargets(rows, codes);
    intel.setData(groups, targets);
    database.setData(targets, { affiliation: intel.names() });
    cases.setData(caseData);
    wellhouse.setData({ breachRows, agentRows, items, daemonRows });
    for (const recorder of recorders) recorder.refresh();
    for (const listener of listeners) listener();
  }

  const write = writer(rpc, load);

  function reveal(id, key) {
    const sub = { groups: intel, cases }[id];
    dialog.close();
    sub.reveal(key);
    open("watchtower", id);
    sub.focus();
  }
  const openGroup = (group) => reveal("groups", group.id);
  const openCase = (id) => reveal("cases", id);

  const updateTarget = (row, values) => write("watchtower_update_runner", {
    p_trace_id: row.id,
    p_name: values.name,
    p_affiliation: values.affiliation,
    p_status: values.status,
    p_role: values.role,
    ...(values.traces === undefined || Number(values.traces) === row.traces ? {} : { p_traces: Number(values.traces) })
  });

  async function submitTraceBatch(entries) {
    if (!can("watchtower.record")) throw new Error("Your rank cannot record traces.");
    let results = [];
    const notice = await write("watchtower_record_traces", { p_entries: entries }, (rows) => { results = rows ?? []; });
    return { results, notice: notice ?? "The trace database is up to date." };
  }

  const database = createWatchtowerDatabase({
    rootEl: sections.database,
    dialog,
    suggestionLists,
    getStatuses,
    getCodes,
    getCharges,
    can,
    clearance,
    extraBlocks: extraBlocks("target"),
    findGroup: (affiliation) => intel.groupFor(affiliation),
    onOpenGroup: openGroup,
    onAddNote: (row, text, kind, details) => write("watchtower_add_note", { p_trace_id: row.id, p_text: text, p_kind: kind, p_details: details }),
    onUpdateTarget: updateTarget,
    onMergeTargets: (row, duplicate) => write("watchtower_merge_targets", { p_keep_id: row.id, p_merge_id: duplicate.id }),
    onRefer: (row, values) => write("watchtower_case_refer", { p_target: row.id, p_trace_at: values.trace || null, p_grounds: values.grounds, p_text: values.text }),
    casesFor: (row) => cases.forTarget(row.id),
    onOpenCase: openCase
  });
  const intel = createCyberintel({
    rootEl: sections.groups,
    dialog,
    can,
    clearance,
    text,
    getStatuses,
    getCodes,
    openTarget: database.openTarget,
    targetLink: database.targetLink,
    findTarget: database.findByName,
    updateTarget,
    write,
    casesFor: (group) => cases.forGroup(group),
    openCase,
    extraBlocks: extraBlocks("group")
  });
  const cases = createCases({
    rootEl: sections.cases,
    dialog,
    getSupabaseClient,
    can,
    clearance,
    text,
    getAccess,
    findTarget: database.findByName,
    findGroup: (name) => intel.groupFor(name),
    openTarget: database.openTarget,
    openGroup,
    write
  });
  function createRecorder(rootEl, intro, submitLabel, method, options = {}) {
    const recorder = createTraceRecorder({ rootEl, intro, submitLabel, method, ...options, text, getCodes, getCharges, renderStatusKey, findRecord: database.findByName, getStatuses, getCodex, canLookup: () => can("watchtower.view"), onSubmitTraceBatch: submitTraceBatch });
    recorders.add(recorder);
    return recorder;
  }
  const wellhouse = createWellhouse({ rootEl: sections.wellhouse, navEl: subnodeNavEl, dialog, rpc, getAccess, can, clearance, text, getCodes, getCodex, write, reload: load, createRecorder });
  const switcher = createSectionSwitcher({
    sections,
    items: [...SECTIONS, ...subnodes],
    can, clearance,
    onShow: (id) => {
      if (id === "wellhouse") return wellhouse.show(inner);
      wellhouse.hide();
      ({ cases: cases.render, groups: intel.render })[id]?.();
    }
  });
  const show = (id, section) => {
    inner = section;
    switcher.show(subNavEl, id);
  };

  return {
    load,
    reset() {
      loadId += 1;
      statuses = createStatusRegistry();
      codes = createCodeBook();
      charges = createChargeBook();
      codex = createCodex();
      database.setData([]);
      intel.reset();
      cases.reset();
      for (const recorder of recorders) recorder.clear();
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
      createRecorder,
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
