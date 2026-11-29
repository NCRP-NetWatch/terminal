import { filterByCapability, pickAvailable, renderNavButtons } from "../navigation.js";
import { createTraceRecorder } from "./recorder.js";
import { createWatchtowerDatabase } from "./database.js";

const PANELS = [
  { id: "recorder", label: "TRACE RECORDER", capability: "watchtower.record" },
  { id: "database", label: "TRACE DATABASE", capability: "watchtower.view" }
];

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
  onSubmitTraceBatch,
  onAddNote,
  onUpdateRunner,
  can = () => false
}) {
  let activePanel = "recorder";
  const database = createWatchtowerDatabase({
    titleEl,
    titleText,
    searchEl,
    sortEl,
    bodyEl,
    notesDialog,
    suggestionLists,
    canAddNote: () => can("watchtower.note"),
    canInvestigate: () => can("watchtower.investigate"),
    canManageCase: () => can("watchtower.lead"),
    onAddNote,
    onUpdateRunner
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
    onSubmitTraceBatch,
    canRecord: () => can("watchtower.record")
  });

  const availablePanels = () => filterByCapability(PANELS, can);

  function showPanel(panel) {
    activePanel = pickAvailable(availablePanels(), panel);
    databasePanelEl.hidden = activePanel !== "database";
    recorderPanelEl.hidden = activePanel !== "recorder";
    if (activePanel === "recorder" && recorderRowsEl.childElementCount === 0) recorder.resetRows();
  }

  return {
    setData(data) {
      database.setData(data);
      recorder.refreshSanctions();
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
