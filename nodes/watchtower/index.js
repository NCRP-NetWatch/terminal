import { filterByCapability, pickAvailable, renderNavButtons } from "../navigation.js";
import { element } from "../dom.js";
import { createTraceRecorder } from "./recorder.js";
import { createWatchtowerDatabase } from "./database.js";
import { createStatusRegistry } from "./rules.js";

const PANELS = [
  { id: "recorder", label: "TRACE RECORDER", capability: "watchtower.record" },
  { id: "database", label: "TRACE DATABASE", capability: "watchtower.view" }
];
const SESSION_EXPIRED = "Your sign-in session has expired. Sign in again and retry.";

function renderStatusKey(listEl, statuses) {
  listEl.replaceChildren(...statuses.list.map((status) => {
    const item = element("div", "key-item");
    const term = element("dt", "", status.code);
    term.dataset.tone = status.tone;
    item.append(term, element("dd", "", status.description));
    return item;
  }));
}

export function createWatchtowerNode({
  viewEl,
  titleEl,
  titleText,
  subNavEl,
  searchEl,
  sortEl,
  bodyEl,
  notesDialog,
  databasePanelEl,
  recorderPanelEl,
  recorderFormEl,
  recorderRowsEl,
  suggestionLists,
  addRowBtn,
  rowCountEl,
  submitBatchBtn,
  recorderMessageEl,
  statusKeyEl,
  defaultStatusEl,
  getSupabaseClient,
  getAccess
}) {
  let activePanel = "recorder";
  let loadId = 0;
  let statuses = createStatusRegistry();
  const can = (capability) => getAccess().can(capability);

  function requireSession() {
    const userId = getAccess().userId;
    if (!userId) throw new Error(SESSION_EXPIRED);
    return userId;
  }

  async function select(enabled, query) {
    if (!enabled) return [];
    const { data, error } = await query();
    if (error) throw error;
    return data ?? [];
  }

  async function load() {
    const id = ++loadId;
    const [statusRows, rows] = await Promise.all([
      select(can("watchtower.view") || can("watchtower.record"), () => getSupabaseClient()
        .from("watchtower_statuses")
        .select("code, tone, description, notice, sort_order, is_default")),
      select(can("watchtower.view"), () => getSupabaseClient()
        .from("watchtower_traces")
        .select("id, name, affiliation, traces, status, notes")
        .order("name", { ascending: true }))
    ]);
    if (id !== loadId) return;
    statuses = createStatusRegistry(statusRows);
    renderStatusKey(statusKeyEl, statuses);
    defaultStatusEl.textContent = statuses.defaultCode || "the default status";
    database.setData(rows);
    recorder.refresh();
  }

  async function runRpc(functionName, args) {
    requireSession();
    const { error } = await getSupabaseClient().rpc(functionName, args);
    if (error) throw error;
    try {
      await load();
    } catch (refreshError) {
      console.error(refreshError);
      throw new Error("Saved, but Watchtower could not refresh. Reopen the node to see the change.");
    }
  }

  async function submitTraceBatch(entries) {
    if (!can("watchtower.record")) throw new Error("Your rank cannot record traces.");
    requireSession();
    const { data, error } = await getSupabaseClient().rpc("watchtower_record_traces", { p_entries: entries });
    if (error) throw error;
    const results = Array.isArray(data) ? data : [];
    try {
      await load();
      return { results, refreshed: true };
    } catch (refreshError) {
      console.error(refreshError);
      return { results, refreshed: false };
    }
  }

  const database = createWatchtowerDatabase({
    titleEl,
    titleText,
    searchEl,
    sortEl,
    bodyEl,
    notesDialog,
    suggestionLists,
    getStatuses: () => statuses,
    canAddNote: () => can("watchtower.note"),
    canInvestigate: () => can("watchtower.investigate"),
    canManageCase: () => can("watchtower.lead"),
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
      p_status: values.status
    })
  });
  const recorder = createTraceRecorder({
    recorderFormEl,
    recorderRowsEl,
    suggestionLists,
    addRowBtn,
    rowCountEl,
    submitBatchBtn,
    recorderMessageEl,
    getRecords: database.getRecords,
    getNotes: database.getNotes,
    getStatuses: () => statuses,
    canSeeCases: () => can("watchtower.investigate"),
    onSubmitTraceBatch: submitTraceBatch,
    canRecord: () => can("watchtower.record")
  });

  const availablePanels = () => filterByCapability(PANELS, can);

  function showPanel(panel) {
    activePanel = pickAvailable(availablePanels(), panel);
    databasePanelEl.hidden = activePanel !== "database";
    recorderPanelEl.hidden = activePanel !== "recorder";
    if (activePanel === "recorder") recorder.ensureRows();
  }

  return {
    load,
    reset() {
      loadId += 1;
      statuses = createStatusRegistry();
      renderStatusKey(statusKeyEl, statuses);
      database.setData([]);
      recorder.clear();
      recorderMessageEl.textContent = "";
      activePanel = "recorder";
    },
    show() {
      viewEl.hidden = false;
      showPanel(activePanel);
      renderNavButtons(subNavEl, availablePanels(), { activeId: activePanel, onSelect: showPanel });
      database.render();
    },
    hide() {
      viewEl.hidden = true;
    }
  };
}
