import { getVisibleNotes, isLogNote, normalizeNotes } from "../../rules/watchtower.js";
import { cell, element, fillDatalist, linkButton, part, statList, toned } from "../../ui/dom.js";
import { compareText, sortByControl } from "../../rules/format.js";
import { buildRunnerFileView } from "./case-file.js";

export function createWatchtowerDatabase({
  rootEl,
  dialog,
  suggestionLists,
  getStatuses,
  canAddNote,
  canInvestigate,
  canManageCase,
  onAddNote,
  onUpdateRunner
}) {
  const totalsEl = part(rootEl, "totals");
  const searchEl = part(rootEl, "search");
  const sortEl = part(rootEl, "sort");
  const bodyEl = part(rootEl, "body");
  let records = [];
  let searchableRecords = [];
  let annotated = new WeakSet();
  const notesByRow = new WeakMap();

  const getNotes = (row) => notesByRow.get(row) ?? normalizeNotes(row.notes);
  const findRecord = (id) => records.find((record) => record.id === id);

  async function reopenAfter(write, row, openView) {
    await write();
    const fresh = findRecord(row.id);
    if (fresh) openView(fresh);
    else dialog.close();
  }

  function openRunner(row) {
    dialog.open(buildRunnerFileView(row, getNotes(row), {
      investigate: canInvestigate(),
      canAddNote: canAddNote(),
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
      const tone = getStatuses().toneOf(row.status);
      const nameButton = linkButton(row.name ?? "", `Open ${canInvestigate() ? "case file" : "file"} for ${row.name}`, () => openRunner(row));
      if (annotated.has(row)) {
        const marker = element("span", "notes-marker", "*");
        marker.setAttribute("aria-hidden", "true");
        nameButton.append(marker);
      }
      const nameCell = element("td");
      nameCell.append(nameButton);

      const tableRow = toned(element("tr"), tone);
      tableRow.append(nameCell, cell(row.affiliation ?? ""), toned(cell(row.status ?? "", tone && "status-tone"), tone), cell(row.traces ?? ""));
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

  for (const control of [searchEl, sortEl]) control.addEventListener("input", renderRows);

  return {
    getRecords: () => records,
    getNotes,
    setData(data) {
      records = Array.isArray(data) ? data : [];
      annotated = new WeakSet();
      searchableRecords = records.map((row) => {
        notesByRow.set(row, normalizeNotes(row.notes));
        const visible = getVisibleNotes(getNotes(row));
        if (visible.some((note) => !isLogNote(note))) annotated.add(row);
        return {
          row,
          fields: [row.name, row.affiliation, row.traces, row.status, ...visible.map((note) => note.text)]
            .map((value) => String(value ?? "").toLowerCase())
        };
      });
      updateSuggestions();
      renderRows();
    },
    render: renderRows
  };
}
