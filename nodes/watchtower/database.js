import { getVisibleNotes, isLogNote, normalizeNotes } from "../notes.js";
import { buildCaseFileView } from "./case-file.js";

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
const STATUS_CLASSES = {
  HOSTILE: "status-hostile",
  DANGEROUS: "status-hostile",
  MONITORED: "status-monitored",
  NEUTRAL: "status-neutral",
  CONTAINED: "status-contained"
};
const SUGGESTION_FIELDS = ["name", "affiliation", "status"];

export function createWatchtowerDatabase({
  titleEl,
  searchEl,
  sortEl,
  bodyEl,
  notesDialog,
  targetSuggestionsEl,
  affiliationSuggestionsEl,
  statusSuggestionsEl,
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

  // After a write the data is reloaded; reopen whichever view was showing on the fresh row.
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
      lists: { name: targetSuggestionsEl.id, affiliation: affiliationSuggestionsEl.id, status: statusSuggestionsEl.id },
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

  function renderRows() {
    const query = searchEl.value.trim().toLowerCase();
    const [sortField, sortDirection] = sortEl.value.split("-");
    const direction = sortDirection === "desc" ? -1 : 1;
    const rows = searchableRecords
      .filter(({ fields }) => fields.some((value) => value.includes(query)))
      .map(({ row }) => row)
      .sort((a, b) => {
        const comparison = sortField === "traces"
          ? (Number(a.traces) || 0) - (Number(b.traces) || 0)
          : collator.compare(a[sortField] ?? "", b[sortField] ?? "");
        return comparison === 0
          ? collator.compare(a.name ?? "", b.name ?? "")
          : comparison * direction;
      });

    const fragment = document.createDocumentFragment();
    for (const row of rows) {
      const tableRow = document.createElement("tr");
      const statusRaw = String(row.status ?? "").trim().toUpperCase();
      const statusClass = STATUS_CLASSES[statusRaw] ?? "";
      if (statusClass) tableRow.classList.add(`row-${statusClass}`);

      const nameCell = document.createElement("td");
      const nameButton = document.createElement("button");
      const notes = getVisibleNotes(getNotes(row));
      const hasNotes = notes.some((note) => !isLogNote(note));
      nameButton.type = "button";
      nameButton.className = "person-name";
      nameButton.textContent = row.name ?? "";
      nameButton.setAttribute("aria-label", canInvestigate()
        ? `Open case file for ${row.name}`
        : hasNotes
          ? `Open ${notes.length} notes for ${row.name}`
          : notes.length
            ? `Open trace log for ${row.name}`
            : `Open notes for ${row.name}`);
      if (hasNotes) {
        const marker = document.createElement("span");
        marker.className = "notes-marker";
        marker.textContent = "*";
        marker.setAttribute("aria-hidden", "true");
        nameButton.append(marker);
      }
      nameButton.addEventListener("click", () => openRunner(row));
      nameCell.append(nameButton);

      const affiliationCell = document.createElement("td");
      affiliationCell.textContent = row.affiliation ?? "";
      const tracesCell = document.createElement("td");
      tracesCell.textContent = row.traces ?? "";
      const statusCell = document.createElement("td");
      statusCell.textContent = row.status ?? "";
      if (statusClass) statusCell.className = statusClass;
      tableRow.append(nameCell, affiliationCell, statusCell, tracesCell);
      fragment.append(tableRow);
    }
    bodyEl.replaceChildren(fragment);
  }

  function updateSuggestions() {
    const suggestions = Object.fromEntries(SUGGESTION_FIELDS.map((field) => [field, new Map()]));
    for (const record of records) {
      for (const field of SUGGESTION_FIELDS) {
        const values = suggestions[field];
        const value = String(record[field] ?? "").trim();
        const normalized = value.toLocaleLowerCase();
        if (value && !values.has(normalized)) values.set(normalized, value);
      }
    }
    const makeOptions = (field) => [...suggestions[field].values()]
      .sort(collator.compare)
      .map((value) => {
        const option = document.createElement("option");
        option.value = value;
        return option;
      });
    targetSuggestionsEl.replaceChildren(...makeOptions("name"));
    affiliationSuggestionsEl.replaceChildren(...makeOptions("affiliation"));
    statusSuggestionsEl.replaceChildren(...makeOptions("status"));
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
      titleEl.textContent = `Node-01-Watchtower (${records.length})`;
      updateSuggestions();
      renderRows();
    },
    render: renderRows
  };
}
