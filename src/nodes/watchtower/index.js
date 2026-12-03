import { createSectionSwitcher } from "../../ui/navigation.js";
import { keyList, linkButton, part, sectionsOf } from "../../ui/dom.js";
import { unwrap } from "../../db.js";
import { SESSION_EXPIRED } from "../../access.js";
import { createStatusRegistry } from "../../rules/watchtower.js";
import { createTraceRecorder } from "./recorder.js";
import { createWatchtowerDatabase } from "./database.js";

const SECTIONS = [
  { id: "recorder", icon: "recorder", label: "TRACE RECORDER", capability: "watchtower.record" },
  { id: "database", icon: "database", label: "TRACE DATABASE", capability: "watchtower.view", stat: "Targets" }
];
const TONES = [["neutral", "Gray"], ["case", "Cyan"], ["warning", "Amber"], ["danger", "Red"]].map(([value, label]) => ({ value, label }));
const RELOAD_FAILED = "Saved, but Watchtower could not reload. Refresh the page to see the change.";

export function createWatchtowerNode({ viewEl, subNavEl, dialog, getSupabaseClient, getAccess, can }) {
  const sections = sectionsOf(viewEl);
  const statusKeyEl = part(viewEl, "status-key");
  const defaultStatusEl = part(viewEl, "default-status");
  const suggestionLists = {
    name: part(viewEl, "name-suggestions"),
    affiliation: part(viewEl, "affiliation-suggestions")
  };
  let loadId = 0;
  let statuses = createStatusRegistry();
  const canControl = () => can("watchtower.control");

  const select = async (enabled, query) => enabled ? await unwrap(query()) ?? [] : [];

  function setStatuses(rows) {
    statuses = createStatusRegistry(rows);
    keyList(statusKeyEl, statuses.list.map((status) => ({ term: canControl() ? linkButton(status.code, `Edit ${status.code}`, () => openStatus(status)) : status.code, description: status.description, tone: status.tone })));
  }

  function openStatus({ code, description, notice, tone }) {
    dialog.open({
      kicker: "WATCHTOWER // STATUS KEY",
      title: code,
      blocks: [{
        type: "form",
        submitLabel: "Save status",
        note: "Changes what every target with this status shows.",
        fields: [
          { name: "description", label: "Description", type: "textarea", rows: 4, maxLength: 600, value: description, required: true },
          { name: "notice", label: "Notice shown in the Trace Recorder", maxLength: 120, value: notice ?? "" },
          { name: "tone", label: "Color", type: "select", value: tone, options: TONES }
        ],
        async onSubmit(values) {
          await runRpc("watchtower_status_update", { p_code: code, p_description: values.description, p_notice: values.notice, p_tone: values.tone });
          dialog.close();
        }
      }]
    });
  }

  function rpc(functionName, args) {
    if (!getAccess().userId) throw new Error(SESSION_EXPIRED);
    return unwrap(getSupabaseClient().rpc(functionName, args));
  }

  async function load() {
    const id = ++loadId;
    const [statusRows, rows] = await Promise.all([
      select(can("watchtower.view") || can("watchtower.record"), () => getSupabaseClient()
        .from("watchtower_statuses")
        .select("code, tone, description, notice, sort_order, is_default")),
      select(can("watchtower.view"), () => getSupabaseClient().rpc("watchtower_targets"))
    ]);
    if (id !== loadId) return;
    setStatuses(statusRows);
    defaultStatusEl.textContent = statuses.defaultCode || "the default status";
    database.setData(rows);
    recorder.refresh();
  }

  async function refreshAfterSave() {
    try {
      await load();
      return true;
    } catch (refreshError) {
      console.error(refreshError);
      return false;
    }
  }

  async function runRpc(functionName, args) {
    await rpc(functionName, args);
    if (!await refreshAfterSave()) throw new Error(RELOAD_FAILED);
  }

  async function submitTraceBatch(entries) {
    if (!can("watchtower.record")) throw new Error("Your rank cannot record traces.");
    const data = await rpc("watchtower_record_traces", { p_entries: entries });
    return { results: Array.isArray(data) ? data : [], notice: await refreshAfterSave() ? "Watchtower is up to date." : RELOAD_FAILED };
  }

  const database = createWatchtowerDatabase({
    rootEl: sections.database,
    dialog,
    suggestionLists,
    getStatuses: () => statuses,
    canAddNote: () => can("watchtower.note"),
    canInvestigate: () => can("watchtower.investigate"),
    canManageCase: () => can("watchtower.lead"),
    canControl,
    onAddNote: (row, text, kind = "NOTE", details = null) => runRpc("watchtower_add_note", {
      p_trace_id: row.id,
      p_text: text,
      p_kind: kind,
      p_details: details
    }),
    onUpdateRunner: (row, values) => runRpc("watchtower_update_runner", {
      p_trace_id: row.id,
      p_name: values.name,
      p_affiliation: values.affiliation,
      p_status: values.status,
      ...(values.traces === undefined ? {} : { p_traces: Number(values.traces) })
    }),
    onMergeTargets: (row, duplicate) => runRpc("watchtower_merge_targets", { p_keep_id: row.id, p_merge_id: duplicate.id })
  });
  const recorder = createTraceRecorder({
    rootEl: sections.recorder,
    suggestionLists,
    getRecords: database.getRecords,
    getNotes: database.getNotes,
    getStatuses: () => statuses,
    canLookup: () => can("watchtower.view"),
    canSeeCases: () => can("watchtower.investigate"),
    onSubmitTraceBatch: submitTraceBatch,
    canRecord: () => can("watchtower.record")
  });
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can,
    getStats: database.stats,
    onShow: (id) => id === "recorder" && recorder.ensureRows()
  });

  return {
    load,
    reset() {
      loadId += 1;
      setStatuses();
      database.setData([]);
      recorder.clear();
      switcher.reset();
    },
    floors: switcher.floors,
    show(id) {
      switcher.show(subNavEl, id);
      database.render();
    }
  };
}
