import { getVisibleNotes, isLogNote, normalizeNotes } from "../notes.js";
import { cell, element, fillDatalist, linkButton, statList } from "../dom.js";
import { compareText, sortByControl } from "../format.js";
import { buildRunnerFileView } from "./case-file.js";

export function createWatchtowerDatabase({
  totalsEl,
  searchEl,
  sortEl,
  bodyEl,
  notesDialog,
  suggestionLists,
  getStatuses,
  canAddNote = () => false,
  canInvestigate = () => false,
  canManageCase = () => false,
  onAddNote,
  onUpdateRunner
}) {
  let records = [];
  let searchableRecords = [];
  const notesByRow = new WeakMap();

  const getNotes = (row) => notesByRow.get(row) ?? normalizeNotes(row.notes);
  const findRecord = (id) => records.find((record) => record.id === id);

  async function reopenAfter(write, row, openView) {
    await write();
    const fresh = findRecord(row.id);
    if (fresh) openView(fresh);
    else notesDialog.close();
  }

  const investigates = () => canInvestigate() && Boolean(onUpdateRunner);

  function openRunner(row) {
    notesDialog.open(buildRunnerFileView(row, getNotes(row), {
      investigate: investigates(),
      canAddNote: canAddNote() && Boolean(onAddNote),
      canManageCase: canManageCase(),
      statuses: getStatuses(),
      lists: Object.fromEntries(Object.entries(suggestionLists).map(([field, listEl]) => [field, listEl.id])),
      actions: {
        onUpdateRunner: (values) => reopenAfter(() => onUpdateRunner(row, values), row, openRunner),
        onAddEntry: (kind, text, details) => reopenAfter(() => onAddNote(row, text, kind, details), row, openRunner)
      }
    }));
  }

  function renderRows() {
    const query = searchEl.value.trim().toLowerCase();
    const matches = searchableRecords
      .filter(({ fields }) => fields.some((value) => value.includes(query)))
      .map(({ row }) => row);
    const rows = sortByControl(matches, sortEl.value, {
      numericFields: ["traces"],
      tiebreak: (a, b) => compareText(a.name, b.name)
    });
    statList([
      { label: "Targets", value: String(records.length) },
      { label: "Shown", value: String(rows.length) }
    ], totalsEl);

    bodyEl.replaceChildren(...rows.map((row) => {
      const tableRow = element("tr");
      const tone = getStatuses().toneOf(row.status);
      if (tone) tableRow.dataset.tone = tone;

      const notes = getVisibleNotes(getNotes(row));
      const hasNotes = notes.some((note) => !isLogNote(note));
      const nameButton = linkButton(row.name ?? "", `Open ${investigates() ? "case file" : "file"} for ${row.name}`, () => openRunner(row));
      if (hasNotes) {
        const marker = element("span", "notes-marker", "*");
        marker.setAttribute("aria-hidden", "true");
        nameButton.append(marker);
      }
      const nameCell = element("td");
      nameCell.append(nameButton);

      const statusCell = cell(row.status ?? "", tone && "status-tone");
      if (tone) statusCell.dataset.tone = tone;
      tableRow.append(nameCell, cell(row.affiliation ?? ""), statusCell, cell(row.traces ?? ""));
      return tableRow;
    }));
  }

  function updateSuggestions() {
    for (const [field, listEl] of Object.entries(suggestionLists)) {
      const values = new Map();
      for (const record of records) {
        const value = String(record[field] ?? "").trim();
        const key = value.toLocaleLowerCase();
        if (value && !values.has(key)) values.set(key, value);
      }
      fillDatalist(listEl, [...values.values()].sort(compareText));
    }
  }

  searchEl.addEventListener("input", renderRows);
  sortEl.addEventListener("change", renderRows);

  return {
    getRecords: () => records,
    getNotes,
    setData(data) {
      records = Array.isArray(data) ? data : [];
      for (const row of records) notesByRow.set(row, normalizeNotes(row.notes));
      searchableRecords = records.map((row) => ({
        row,
        fields: [
          row.name,
          row.affiliation,
          row.traces,
          row.status,
          ...getVisibleNotes(getNotes(row)).map((note) => note.text)
        ].map((value) => String(value ?? "").toLowerCase())
      }));
      updateSuggestions();
      renderRows();
    },
    render: renderRows
  };
}
