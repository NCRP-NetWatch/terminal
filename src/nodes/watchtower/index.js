import { createSectionSwitcher } from "../../ui/navigation.js";
import { keyList, part, sectionsOf, tag } from "../../ui/dom.js";
import { RELOAD_FAILED, reloaded, rowsIf, unwrap, writer } from "../../db.js";
import { createCodeBook, createStatusRegistry, prepareTargets } from "../../rules/watchtower.js";
import { createCodex, loadCodex } from "../../rules/codex.js";
import { choices } from "../../rules/format.js";
import { createTraceRecorder } from "./recorder.js";
import { createWatchtowerDatabase } from "./database.js";
import { createGangIntel } from "./groups.js";
import { createCases } from "./cases.js";
import { createWellhouse } from "../wellhouse/index.js";

const SECTIONS = [
  { id: "cases", icon: "documents", label: "CASES", capability: "watchtower.note" },
  { id: "groups", icon: "groups", label: "GANG INTELLIGENCE", capability: "watchtower.view" },
  { id: "recorder", icon: "recorder", label: "TRACE RECORDER", capability: "watchtower.record" },
  { id: "database", icon: "database", label: "TRACE DATABASE", capability: "watchtower.view" }
];
const TONES = choices([["neutral", "Gray"], ["case", "Cyan"], ["warning", "Amber"], ["danger", "Red"]]);

export function createWatchtowerNode({ viewEl, subNavEl, subnodeNavEl, subnodes, dialog, getSupabaseClient, rpc, getAccess, can, clearance, text }) {
  const sections = sectionsOf(viewEl);
  const suggestionLists = {
    name: part(viewEl, "name-suggestions"),
    affiliation: part(viewEl, "affiliation-suggestions")
  };
  let loadId = 0;
  let statuses = createStatusRegistry();
  let codes = createCodeBook();
  let codex = createCodex();
  let inner;
  const getStatuses = () => statuses;
  const getCodes = () => codes;
  const getCodex = () => codex;
  const canControl = () => can("watchtower.control");

  function setStatuses(rows) {
    statuses = createStatusRegistry(rows);
    for (const list of viewEl.querySelectorAll('[data-part="status-key"]')) keyList(list, statuses.list.map((status) => ({ term: tag({ label: status.code, tone: status.tone, ...(canControl() && { onClick: () => openStatus(status), ariaLabel: `Edit ${status.code}` }) }), description: status.description })));
  }

  function openStatus({ code, description, notice, tone }) {
    dialog.open({
      kicker: "WATCHTOWER // STATUS KEY",
      title: code,
      blocks: [dialog.form({
        submitLabel: "Save status",
        note: "Changes what every target with this status shows.",
        fields: [
          { name: "description", label: "Description", type: "textarea", rows: 4, maxLength: 600, value: description, required: true },
          { name: "notice", label: "Notice shown in the Trace Recorder", maxLength: 120, value: notice ?? "" },
          { name: "tone", label: "Color", type: "select", value: tone, options: TONES }
        ],
        run: (values) => write("watchtower_status_update", { p_code: code, p_description: values.description, p_notice: values.notice, p_tone: values.tone })
      })]
    });
  }

  async function load() {
    const id = ++loadId;
    const deep = can("node.wellhouse");
    const [statusRows, codeRows, rows, groupRows, breachRows, agentRows, items, daemonRows, nextCodex, caseData] = await Promise.all([
      ...[["watchtower_statuses", "code, tone, description, notice, sort_order, is_default"], ["watchtower_codes", "category, code, label, tone, sort_order"]]
        .map(([name, columns]) => rowsIf(can("watchtower.view") || can("watchtower.record"), () => unwrap(getSupabaseClient().from(name).select(columns)))),
      ...["watchtower_targets", "watchtower_groups"].map((name) => rowsIf(can("watchtower.view"), () => rpc(name))),
      ...["watchtower_breaches", "watchtower_agents"].map((name) => rowsIf(deep && can("watchtower.record"), () => rpc(name))),
      ...["armory_items", "armory_daemons"].map((name) => rowsIf(deep && can("armory.view"), () => rpc(name))),
      loadCodex(rpc, can("codex.view")),
      can("watchtower.note") ? rpc("watchtower_cases") : null
    ]);
    if (id !== loadId) return;
    codes = createCodeBook(codeRows);
    codex = nextCodex;
    const targets = prepareTargets(rows, codes);
    setStatuses(statusRows);
    intel.setData(groupRows, targets);
    database.setData(targets, { affiliation: intel.names() });
    cases.setData(caseData);
    recorder.refresh();
    wellhouse.setData({ breachRows, agentRows, items, daemonRows });
  }

  const write = writer(rpc, load);

  function openGroup(group) {
    dialog.close();
    intel.reveal(group.id);
    show("groups");
    intel.focus();
  }

  function openCase(id) {
    dialog.close();
    cases.reveal(id);
    show("cases");
    cases.focus();
  }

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
    const results = await rpc("watchtower_record_traces", { p_entries: entries }) ?? [];
    return { results, notice: await reloaded(load) ? "Watchtower is up to date." : RELOAD_FAILED };
  }

  const database = createWatchtowerDatabase({
    rootEl: sections.database,
    dialog,
    suggestionLists,
    getStatuses,
    getCodes,
    can,
    clearance,
    findGroup: (affiliation) => intel.groupFor(affiliation),
    onOpenGroup: openGroup,
    onAddNote: (row, text, kind, details) => write("watchtower_add_note", {
      p_trace_id: row.id,
      p_text: text,
      p_kind: kind,
      p_details: details
    }),
    onUpdateTarget: updateTarget,
    onMergeTargets: (row, duplicate) => write("watchtower_merge_targets", { p_keep_id: row.id, p_merge_id: duplicate.id }),
    onRefer: (row, values) => write("watchtower_case_refer", { p_target: row.id, p_trace_at: values.trace || null, p_grounds: values.grounds, p_text: values.text }),
    casesFor: (row) => cases.forTarget(row.id),
    onOpenCase: openCase
  });
  const intel = createGangIntel({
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
    openCase
  });
  const cases = createCases({
    rootEl: sections.cases,
    dialog,
    getSupabaseClient,
    can,
    clearance,
    text,
    getAccess,
    getCodes,
    findTarget: database.findByName,
    findGroup: (name) => intel.groupFor(name),
    openTarget: database.openTarget,
    openGroup,
    write
  });
  const createRecorder = (rootEl, intro, submitLabel, method) => createTraceRecorder({ rootEl, intro, submitLabel, method, text, findRecord: database.findByName, getStatuses, getCodex, canLookup: () => can("watchtower.view"), onSubmitTraceBatch: submitTraceBatch });
  const recorder = createRecorder(sections.recorder, "watchtower.recorder", "Submit trace batch");
  const wellhouse = createWellhouse({ rootEl: sections.wellhouse, navEl: subnodeNavEl, dialog, rpc, getAccess, can, clearance, text, getCodes, getCodex, write, reload: load, createRecorder });
  const switcher = createSectionSwitcher({
    sections,
    items: [...SECTIONS, ...subnodes],
    can, clearance,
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
    reset() {
      loadId += 1;
      setStatuses();
      codes = createCodeBook();
      codex = createCodex();
      database.setData([]);
      intel.reset();
      cases.reset();
      recorder.clear();
      wellhouse.reset();
      switcher.reset();
    },
    pending: switcher.pending,
    subnodes: { wellhouse: { pending: wellhouse.pending } },
    show,
    hide: wellhouse.hide
  };
}
