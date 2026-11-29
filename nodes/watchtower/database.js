import { getVisibleNotes, isLogNote, normalizeNotes } from "../notes.js";
import { cell, element, fillDatalist, linkButton } from "../dom.js";
import { compareText, sortByControl } from "../format.js";
import { buildCaseFileView } from "./case-file.js";
import { getRunnerStatus } from "./rules.js";

export function createWatchtowerDatabase({
  titleEl,
  titleText,
  searchEl,
  sortEl,
  bodyEl,
  notesDialog,
  suggestionLists,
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

  function openNotes(row) {
    notesDialog.open({
      kicker: "WATCHTOWER // NETRUNNER FILE",
      title: row.name ?? "Unknown",
      blocks: [
        { type: "notes", notes: getVisibleNotes(getNotes(row)) },
        canAddNote() && onAddNote && {
          type: "form",
          submitLabel: "Add note",
          pendingText: "Adding note…",
          fields: [{ name: "text", label: "Add note", type: "textarea", maxLength: 1000, required: true }],
          onSubmit: ({ text }) => reopenAfter(() => onAddNote(row, text), row, openNotes)
        }
      ]
    });
  }

  function openCaseFile(row) {
    notesDialog.open(buildCaseFileView(row, getNotes(row), {
      access: { canManageCase: canManageCase() },
      lists: Object.fromEntries(Object.entries(suggestionLists).map(([field, listEl]) => [field, listEl.id])),
      actions: {
        onUpdateRunner: (values) => reopenAfter(() => onUpdateRunner(row, values), row, openCaseFile),
        onAddEntry: (kind, text, details) => reopenAfter(() => onAddNote(row, text, kind, details), row, openCaseFile)
      }
    }));
  }

  function openRunner(row) {
    if (canInvestigate() && onUpdateRunner) openCaseFile(row);
    else openNotes(row);
  }

  function describeOpenAction(row, notes, hasNotes) {
    if (canInvestigate()) return `Open case file for ${row.name}`;
    if (hasNotes) return `Open ${notes.length} notes for ${row.name}`;
    return notes.length ? `Open trace log for ${row.name}` : `Open notes for ${row.name}`;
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

    bodyEl.replaceChildren(...rows.map((row) => {
      const tableRow = element("tr");
      const status = getRunnerStatus(row.status);
      if (status) tableRow.classList.add(`row-status-${status}`);

      const notes = getVisibleNotes(getNotes(row));
      const hasNotes = notes.some((note) => !isLogNote(note));
      const nameButton = linkButton(row.name ?? "", describeOpenAction(row, notes, hasNotes), () => openRunner(row));
      if (hasNotes) {
        const marker = element("span", "notes-marker", "*");
        marker.setAttribute("aria-hidden", "true");
        nameButton.append(marker);
      }
      const nameCell = element("td");
      nameCell.append(nameButton);

      const statusCell = cell(row.status ?? "");
      if (status) statusCell.className = `status-${status}`;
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
      titleEl.textContent = `${titleText} (${records.length})`;
      updateSuggestions();
      renderRows();
    },
    render: renderRows
  };
}
