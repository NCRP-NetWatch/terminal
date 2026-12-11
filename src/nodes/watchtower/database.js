import { NOTE_KINDS, caseCodeOf, caseState } from "../../rules/watchtower.js";
import { cell, compose, countStrip, element, fillDatalist, linkButton, part, portion, statusCell, toned } from "../../ui/dom.js";
import { compareText, foldText, sortByControl, sumOf, textMatcher } from "../../rules/format.js";
import { buildTargetFileView } from "./case-file.js";
import { gangTag } from "./groups.js";

export function createWatchtowerDatabase({
  rootEl,
  dialog,
  suggestionLists,
  getStatuses,
  getCodes,
  can,
  clearance,
  findGroup,
  onOpenGroup,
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

  const groupLink = (affiliation) => {
    const group = findGroup(affiliation);
    return group ? gangTag(group, affiliation, () => onOpenGroup(group)) : affiliation;
  };

  function openTarget(row) {
    dialog.open(buildTargetFileView(row, {
      can,
      clearance,
      statuses: getStatuses(),
      roles: getCodes().list("role"),
      findTarget: findByName,
      linkedCases: linkedCasesFor(row),
      affiliation: row.affiliation && groupLink(row.affiliation),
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

  const targetLink = (row) => linkButton(row.name, `Open ${canInvestigate() ? "case file" : "target file"} for ${row.name}`, () => openTarget(row));

  function renderRows() {
    const matches = textMatcher(searchEl.value);
    const rows = sortByControl(records.filter((row) => matches([row.name, row.affiliation, row.roleLabel, row.traces, row.status, ...row.openCases.map(caseState), ...row.written.map((note) => note.text)])), sortEl.value, {
      numericFields: ["traces", "status"],
      valueOf: { status: (row) => getStatuses().get(row.status)?.sort_order },
      tiebreak: (a, b) => compareText(a.name, b.name)
    });
    countStrip([["Targets", records.length], ["Shown", rows.length], ...(canInvestigate() ? [[portion("Open cases", clearance("watchtower.investigate")), sumOf(records, (row) => row.openCases.length)]] : [])], totalsEl);

    bodyEl.replaceChildren(...rows.map((row) => {
      const tone = getStatuses().toneOf(row.status);
      const nameButton = targetLink(row);
      if (row.written.length) {
        const marker = element("span", "notes-marker", "*");
        marker.setAttribute("aria-hidden", "true");
        nameButton.append(marker);
      }
      const tableRow = toned(element("tr"), tone);
      tableRow.append(cell(nameButton), compose("td", "", groupLink(row.affiliation ?? ""), row.role && element("small", "", row.roleLabel)), statusCell(row.status, tone), cell(row.traces));
      return tableRow;
    }));
  }

  function updateSuggestions(extra) {
    for (const [field, listEl] of Object.entries(suggestionLists)) {
      const values = new Map();
      for (const raw of [...(extra[field] ?? []), ...records.map((record) => record[field])]) {
        const value = String(raw ?? "").trim();
        const key = foldText(value);
        if (value && !values.has(key)) values.set(key, value);
      }
      fillDatalist(listEl, [...values.values()].sort(compareText));
    }
  }

  for (const control of [searchEl, sortEl]) control.addEventListener("input", renderRows);

  return {
    findByName,
    openTarget,
    targetLink,
    setData(data, extra = {}) {
      records = data;
      updateSuggestions(extra);
      renderRows();
    }
  };
}
