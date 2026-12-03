import { NOTE_KINDS, caseCode, caseCodeOf, getCases, getVisibleNotes, isLogNote, normalizeNotes } from "../../rules/watchtower.js";
import { cell, countStrip, element, fillDatalist, linkButton, part, statusCell, toned } from "../../ui/dom.js";
import { compareText, foldText, sortByControl, textMatcher } from "../../rules/format.js";
import { buildRunnerFileView } from "./case-file.js";

export function createWatchtowerDatabase({
  rootEl,
  dialog,
  suggestionLists,
  getStatuses,
  canAddNote,
  canInvestigate,
  canManageCase,
  canControl,
  onAddNote,
  onUpdateRunner,
  onMergeTargets
}) {
  const totalsEl = part(rootEl, "totals");
  const searchEl = part(rootEl, "search");
  const sortEl = part(rootEl, "sort");
  const bodyEl = part(rootEl, "body");
  let records = [];
  let searchableRecords = [];
  let annotated = new WeakSet();
  let openCaseCount = 0;
  const notesByRow = new WeakMap();

  const getNotes = (row) => notesByRow.get(row) ?? normalizeNotes(row.notes);
  const findRecord = (id) => records.find((record) => record.id === id);
  const findByName = (name, except) => records.find((record) => record !== except && foldText(record.name) === foldText(name));

  async function reopenAfter(write, row, openView) {
    await write();
    const fresh = findRecord(row.id);
    if (fresh) openView(fresh);
    else dialog.close();
  }

  function linkedCasesFor(row) {
    const name = foldText(row.name);
    const links = new Map();
    for (const record of records) {
      if (record === row) continue;
      for (const note of getNotes(record)) {
        if (note.kind === NOTE_KINDS.ASSOCIATE && foldText(note.details.name) === name) links.set(`${record.id}|${caseCodeOf(note)}`, { record, note });
      }
    }
    return [...links.values()];
  }

  function openRunner(row) {
    const investigate = canInvestigate();
    dialog.open(buildRunnerFileView(row, getNotes(row), {
      investigate,
      canAddNote: canAddNote(),
      canManageCase: canManageCase(),
      canControl: canControl(),
      statuses: getStatuses(),
      lists: Object.fromEntries(Object.entries(suggestionLists).map(([field, listEl]) => [field, listEl.id])),
      findTarget: findByName,
      linkedCases: investigate ? linkedCasesFor(row) : [],
      actions: {
        onUpdateRunner: (values) => reopenAfter(() => onUpdateRunner(row, values), row, openRunner),
        onAddEntry: (kind, text, details) => reopenAfter(() => onAddNote(row, text, kind, details), row, openRunner),
        onMerge(name) {
          const duplicate = findByName(name, row);
          if (!duplicate) throw new Error(foldText(name) === foldText(row.name) ? "Choose a different target file to merge." : "No target file has that name.");
          return reopenAfter(() => onMergeTargets(row, duplicate), row, openRunner);
        },
        onOpenTarget: openRunner
      }
    }));
  }

  function renderRows() {
    const matches = textMatcher(searchEl.value);
    const rows = sortByControl(searchableRecords.filter(({ fields }) => matches(fields)).map(({ row }) => row), sortEl.value, {
      numericFields: ["traces", "status"],
      valueOf: { status: (row) => getStatuses().get(row.status)?.sort_order },
      tiebreak: (a, b) => compareText(a.name, b.name)
    });
    countStrip([["Targets", records.length], ["Shown", rows.length], ...(canInvestigate() ? [["Open cases", openCaseCount]] : [])], totalsEl);

    bodyEl.replaceChildren(...rows.map((row) => {
      const tone = getStatuses().toneOf(row.status);
      const nameButton = linkButton(row.name ?? "", `Open ${canInvestigate() ? "case file" : "target file"} for ${row.name}`, () => openRunner(row));
      if (annotated.has(row)) {
        const marker = element("span", "notes-marker", "*");
        marker.setAttribute("aria-hidden", "true");
        nameButton.append(marker);
      }
      const tableRow = toned(element("tr"), tone);
      tableRow.append(cell(nameButton), cell(row.affiliation ?? ""), statusCell(row.status ?? "", tone), cell(row.traces ?? ""));
      return tableRow;
    }));
  }

  function updateSuggestions() {
    for (const [field, listEl] of Object.entries(suggestionLists)) {
      const values = new Map();
      for (const record of records) {
        const value = String(record[field] ?? "").trim();
        const key = foldText(value);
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
      openCaseCount = 0;
      searchableRecords = records.map((row) => {
        notesByRow.set(row, normalizeNotes(row.notes));
        const visible = getVisibleNotes(getNotes(row));
        const openCases = getCases(getNotes(row)).filter((item) => item.open).map((item) => `${caseCode(item.number)} open`);
        openCaseCount += openCases.length;
        if (visible.some((note) => !isLogNote(note))) annotated.add(row);
        return { row, fields: [row.name, row.affiliation, row.traces, row.status, ...openCases, ...visible.map((note) => note.text)] };
      });
      updateSuggestions();
      renderRows();
    },
    render: renderRows,
    stats: () => [["Targets", records.length]]
  };
}
