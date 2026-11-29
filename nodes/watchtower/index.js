import { renderNavButtons } from "../navigation.js";
import { createTraceRecorder } from "./recorder.js";
import { createWatchtowerDatabase } from "./database.js";

const WATCHTOWER_PANELS = [
  { id: "recorder", label: "TRACE RECORDER" },
  { id: "database", label: "TRACE DATABASE" }
];

export function createWatchtowerNode({
  viewEl,
  titleEl,
  subNavEl,
  searchEl,
  sortEl,
  bodyEl,
  notesDialog,
  databasePanelEl,
  recorderPanelEl,
  recorderFormEl,
  recorderRowsEl,
  targetSuggestionsEl,
  affiliationSuggestionsEl,
  statusSuggestionsEl,
  addRowBtn,
  rowCountEl,
  submitBatchBtn,
  recorderMessageEl,
  onSubmitTraceBatch,
  onAddNote,
  onUpdateRunner,
  can = () => false
}) {
  let activePanel = "recorder";
  const database = createWatchtowerDatabase({
    titleEl,
    searchEl,
    sortEl,
    bodyEl,
    notesDialog,
    targetSuggestionsEl,
    affiliationSuggestionsEl,
    statusSuggestionsEl,
    canAddNote: () => can("watchtower.note"),
    canInvestigate: () => can("watchtower.investigate"),
    canManageCase: () => can("watchtower.lead"),
    onAddNote,
    onUpdateRunner
  });
  const recorder = createTraceRecorder({
    recorderFormEl,
    recorderRowsEl,
    targetSuggestionsEl,
    affiliationSuggestionsEl,
    statusSuggestionsEl,
    addRowBtn,
    rowCountEl,
    submitBatchBtn,
    recorderMessageEl,
    getRecords: database.getRecords,
    onSubmitTraceBatch,
    canRecord: () => can("watchtower.record")
  });

  const PANEL_CAPABILITIES = { recorder: "watchtower.record", database: "watchtower.view" };
  const availablePanels = () => WATCHTOWER_PANELS.filter((panel) => can(PANEL_CAPABILITIES[panel.id]));

  function showPanel(panel) {
    const available = availablePanels();
    if (!available.some((item) => item.id === panel)) panel = available[0]?.id;
    activePanel = panel;
    databasePanelEl.hidden = panel !== "database";
    recorderPanelEl.hidden = panel !== "recorder";
    if (panel === "recorder" && recorderRowsEl.childElementCount === 0) recorder.resetRows();
  }

  return {
    setData(data) {
      database.setData(data);
      recorder.refreshSanctions();
    },
    show() {
      viewEl.hidden = false;
      showPanel(activePanel);
      renderNavButtons(subNavEl, availablePanels(), {
        activeId: activePanel,
        onSelect: showPanel
      });
      database.render();
    },
    hide() {
      viewEl.hidden = true;
      notesDialog.close();
    }
  };
}
