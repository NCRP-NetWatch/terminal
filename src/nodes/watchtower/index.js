import { createSectionSwitcher } from "../../ui/navigation.js";
import { keyList, part, sectionsOf, tag } from "../../ui/dom.js";
import { RELOAD_FAILED, reloadIfRefused, reloaded, rowsIf, unwrap } from "../../db.js";
import { DEEP_DIVE, createCodeBook, createStatusRegistry, prepareTargets } from "../../rules/watchtower.js";
import { createCodex, loadCodex } from "../../rules/codex.js";
import { choices } from "../../rules/format.js";
import { createTraceRecorder } from "./recorder.js";
import { createWatchtowerDatabase } from "./database.js";
import { createGangIntel } from "./groups.js";
import { createBreachLog } from "./breaches.js";

const SECTIONS = [
  { id: "blackwall", icon: "blackwall", label: "BLACKWALL BREACHES", capability: "watchtower.record" },
  { id: "deep-dive", icon: "deep-dive", label: "DEEP DIVE RECORDER", capability: "watchtower.record" },
  { id: "groups", icon: "groups", label: "GANG INTELLIGENCE", capability: "watchtower.view" },
  { id: "recorder", icon: "recorder", label: "TRACE RECORDER", capability: "watchtower.record" },
  { id: "database", icon: "database", label: "TRACE DATABASE", capability: "watchtower.view" }
];
const TONES = choices([["neutral", "Gray"], ["case", "Cyan"], ["warning", "Amber"], ["danger", "Red"]]);

export function createWatchtowerNode({ viewEl, subNavEl, dialog, getSupabaseClient, rpc, getAccess, can, clearance, text }) {
  const sections = sectionsOf(viewEl);
  const statusKeyEls = viewEl.querySelectorAll('[data-part="status-key"]');
  const suggestionLists = {
    name: part(viewEl, "name-suggestions"),
    affiliation: part(viewEl, "affiliation-suggestions")
  };
  let loadId = 0;
  let statuses = createStatusRegistry();
  let codes = createCodeBook();
  let codex = createCodex();
  const getCodes = () => codes;
  const getCodex = () => codex;
  const canControl = () => can("watchtower.control");

  function setStatuses(rows) {
    statuses = createStatusRegistry(rows);
    for (const list of statusKeyEls) keyList(list, statuses.list.map((status) => ({ term: tag({ label: status.code, tone: status.tone, ...(canControl() && { onClick: () => openStatus(status), ariaLabel: `Edit ${status.code}` }) }), description: status.description })));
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
        run: (values) => runRpc("watchtower_status_update", { p_code: code, p_description: values.description, p_notice: values.notice, p_tone: values.tone })
      })]
    });
  }

  async function load() {
    const id = ++loadId;
    const [statusRows, codeRows, rows, groupRows, breachRows, agentRows, nextCodex] = await Promise.all([
      ...[["watchtower_statuses", "code, tone, description, notice, sort_order, is_default"], ["watchtower_codes", "category, code, label, tone, sort_order"]]
        .map(([name, columns]) => rowsIf(can("watchtower.view") || can("watchtower.record"), () => unwrap(getSupabaseClient().from(name).select(columns)))),
      ...["watchtower_targets", "watchtower_groups"].map((name) => rowsIf(can("watchtower.view"), () => rpc(name))),
      ...["watchtower_breaches", "watchtower_agents"].map((name) => rowsIf(can("watchtower.record"), () => rpc(name))),
      loadCodex(rpc, can("codex.view"))
    ]);
    if (id !== loadId) return;
    codes = createCodeBook(codeRows);
    codex = nextCodex;
    const targets = prepareTargets(rows, codes);
    setStatuses(statusRows);
    intel.setData(groupRows, targets);
    database.setData(targets, { affiliation: intel.names() });
    breaches.setData(breachRows, agentRows);
    for (const [id, recorder] of Object.entries(recorders)) {
      part(sections[id], "intro").textContent = text(`watchtower.${id}`, { status: statuses.defaultCode || "the default status" });
      recorder.refresh();
    }
  }

  async function runRpc(name, args, onResult = () => {}) {
    onResult(await rpc(name, args).catch(reloadIfRefused(load)));
    if (!await reloaded(load)) return RELOAD_FAILED;
  }

  function openGroup(group) {
    dialog.close();
    intel.reveal(group.id);
    switcher.show(subNavEl, "groups");
    intel.focus();
  }

  const updateTarget = (row, values) => runRpc("watchtower_update_runner", {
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
    getStatuses: () => statuses,
    getCodes,
    can,
    clearance,
    findGroup: (affiliation) => intel.groupFor(affiliation),
    onOpenGroup: openGroup,
    onAddNote: (row, text, kind, details) => runRpc("watchtower_add_note", {
      p_trace_id: row.id,
      p_text: text,
      p_kind: kind,
      p_details: details
    }),
    onUpdateTarget: updateTarget,
    onMergeTargets: (row, duplicate) => runRpc("watchtower_merge_targets", { p_keep_id: row.id, p_merge_id: duplicate.id })
  });
  const intel = createGangIntel({
    rootEl: sections.groups,
    dialog,
    can,
    clearance,
    text,
    getStatuses: () => statuses,
    getCodes,
    openTarget: database.openTarget,
    targetLink: database.targetLink,
    findTarget: database.findByName,
    updateTarget,
    write: runRpc
  });
  const recorders = Object.fromEntries([["recorder", null], ["deep-dive", DEEP_DIVE]].map(([id, method]) => [id, createTraceRecorder({
    rootEl: sections[id],
    method,
    findRecord: database.findByName,
    getStatuses: () => statuses,
    getCodex,
    canLookup: () => can("watchtower.view"),
    onSubmitTraceBatch: submitTraceBatch
  })]));
  const breaches = createBreachLog({ rootEl: sections.blackwall, dialog, can, text, getCodes, getCodex, getUserId: () => getAccess().userId, write: runRpc });
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can, clearance,
    onShow: (id) => (id === "groups" ? intel.render : recorders[id]?.ensureRows)?.()
  });

  return {
    load,
    reset() {
      loadId += 1;
      setStatuses();
      codes = createCodeBook();
      codex = createCodex();
      database.setData([]);
      breaches.reset();
      intel.reset();
      for (const recorder of Object.values(recorders)) recorder.clear();
      switcher.reset();
    },
    pending: switcher.pending,
    show: (id) => switcher.show(subNavEl, id)
  };
}
