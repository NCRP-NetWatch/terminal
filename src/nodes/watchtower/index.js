import { createSectionSwitcher } from "../../ui/navigation.js";
import { keyList, linkButton, part, sectionsOf } from "../../ui/dom.js";
import { RELOAD_FAILED, reloaded, unwrap } from "../../db.js";
import { createStatusRegistry } from "../../rules/watchtower.js";
import { createTraceRecorder } from "./recorder.js";
import { createWatchtowerDatabase } from "./database.js";

const SECTIONS = [
  { id: "recorder", icon: "recorder", label: "TRACE RECORDER", capability: "watchtower.record" },
  { id: "database", icon: "database", label: "TRACE DATABASE", capability: "watchtower.view", stat: "Targets" }
];
const TONES = [["neutral", "Gray"], ["case", "Cyan"], ["warning", "Amber"], ["danger", "Red"]].map(([value, label]) => ({ value, label }));

export function createWatchtowerNode({ viewEl, subNavEl, dialog, getSupabaseClient, rpc, can }) {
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

  const select = async (enabled, query) => enabled ? await query() ?? [] : [];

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
          const notice = await runRpc("watchtower_status_update", { p_code: code, p_description: values.description, p_notice: values.notice, p_tone: values.tone });
          if (!notice) dialog.close();
          return notice;
        }
      }]
    });
  }

  async function load() {
    const id = ++loadId;
    const [statusRows, rows] = await Promise.all([
      select(can("watchtower.view") || can("watchtower.record"), () => unwrap(getSupabaseClient()
        .from("watchtower_statuses")
        .select("code, tone, description, notice, sort_order, is_default"))),
      select(can("watchtower.view"), () => rpc("watchtower_targets"))
    ]);
    if (id !== loadId) return;
    setStatuses(statusRows);
    defaultStatusEl.textContent = statuses.defaultCode || "the default status";
    database.setData(rows);
    recorder.refresh();
  }

  async function runRpc(name, args) {
    await rpc(name, args);
    if (!await reloaded(load)) return RELOAD_FAILED;
  }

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
    can,
    onAddNote: (row, text, kind, details) => runRpc("watchtower_add_note", {
      p_trace_id: row.id,
      p_text: text,
      p_kind: kind,
      p_details: details
    }),
    onUpdateTarget: (row, values) => runRpc("watchtower_update_runner", {
      p_trace_id: row.id,
      p_name: values.name,
      p_affiliation: values.affiliation,
      p_status: values.status,
      ...(values.traces === undefined || Number(values.traces) === row.traces ? {} : { p_traces: Number(values.traces) })
    }),
    onMergeTargets: (row, duplicate) => runRpc("watchtower_merge_targets", { p_keep_id: row.id, p_merge_id: duplicate.id })
  });
  const recorder = createTraceRecorder({
    rootEl: sections.recorder,
    findRecord: database.findByName,
    getStatuses: () => statuses,
    canLookup: () => can("watchtower.view"),
    onSubmitTraceBatch: submitTraceBatch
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
    show: (id) => switcher.show(subNavEl, id)
  };
}
