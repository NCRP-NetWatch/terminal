import { NOTE_KINDS, caseCodeOf, caseState, prepareTargets } from "../../rules/watchtower.js";
import { cell, countStrip, element, fillDatalist, linkButton, part, statusCell, toned } from "../../ui/dom.js";
import { compareText, foldText, sortByControl, textMatcher } from "../../rules/format.js";
import { buildTargetFileView } from "./case-file.js";

export function createWatchtowerDatabase({
  rootEl,
  dialog,
  suggestionLists,
  getStatuses,
  can,
  onAddNote,
  onUpdateTarget,
  onMergeTargets
}) {
  const totalsEl = part(rootEl, "totals");
  const searchEl = part(rootEl, "search");
  const sortEl = part(rootEl, "sort");
  const bodyEl = part(rootEl, "body");
  let records = [];
  const canInvestigate = () => can("watchtower.investigate");
  const findByName = (name, except) => records.find((record) => record !== except && foldText(record.name) === foldText(name));

  async function reopenAfter(row, write) {
    const notice = await write();
    if (notice) return notice;
    const fresh = records.find((record) => record.id === row.id);
    if (fresh) openTarget(fresh);
    else dialog.close();
  }

  function linkedCasesFor(row) {
    const name = foldText(row.name);
    const links = new Map();
    for (const record of records) {
      if (record === row) continue;
      for (const note of record.notes) {
        if (note.kind === NOTE_KINDS.ASSOCIATE && foldText(note.details.name) === name) links.set(`${record.id}|${caseCodeOf(note)}`, { record, note });
      }
    }
    return [...links.values()];
  }

  function openTarget(row) {
    dialog.open(buildTargetFileView(row, {
      can,
      statuses: getStatuses(),
      findTarget: findByName,
      linkedCases: linkedCasesFor(row),
      actions: {
        onUpdateTarget: (values) => reopenAfter(row, () => onUpdateTarget(row, values)),
        onAddEntry: (kind, text, details) => reopenAfter(row, () => onAddNote(row, text, kind, details)),
        onMerge(name) {
          const duplicate = findByName(name, row);
          if (!duplicate) throw new Error(foldText(name) === foldText(row.name) ? "Choose a different target file to merge." : "No target file has that name.");
          return reopenAfter(row, () => onMergeTargets(row, duplicate));
        },
        onOpenTarget: openTarget
      }
    }));
  }

  function renderRows() {
    const matches = textMatcher(searchEl.value);
    const rows = sortByControl(records.filter((row) => matches([row.name, row.affiliation, row.traces, row.status, ...row.openCases.map(caseState), ...row.written.map((note) => note.text)])), sortEl.value, {
      numericFields: ["traces", "status"],
      valueOf: { status: (row) => getStatuses().get(row.status)?.sort_order },
      tiebreak: (a, b) => compareText(a.name, b.name)
    });
    countStrip([["Targets", records.length], ["Shown", rows.length], ...(canInvestigate() ? [["Open cases", records.reduce((sum, row) => sum + row.openCases.length, 0)]] : [])], totalsEl);

    bodyEl.replaceChildren(...rows.map((row) => {
      const tone = getStatuses().toneOf(row.status);
      const nameButton = linkButton(row.name, `Open ${canInvestigate() ? "case file" : "target file"} for ${row.name}`, () => openTarget(row));
      if (row.written.length) {
        const marker = element("span", "notes-marker", "*");
        marker.setAttribute("aria-hidden", "true");
        nameButton.append(marker);
      }
      const tableRow = toned(element("tr"), tone);
      tableRow.append(cell(nameButton), cell(row.affiliation ?? ""), statusCell(row.status, tone), cell(row.traces));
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
    findByName,
    setData(data) {
      records = prepareTargets(data);
      updateSuggestions();
      renderRows();
    },
    stats: () => [["Targets", records.length]]
  };
}
