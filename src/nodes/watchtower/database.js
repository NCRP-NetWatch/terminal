import { underInvestigation } from "../../rules/cases.js";
import { button, cell, compose, element, fillDatalist, fillRows, linkButton, part, portion, statusCell, toned } from "../../ui/dom.js";
import { compareText, foldText, formatCount, sortByControl, textMatcher } from "../../rules/format.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { describe } from "../../ui/tips.js";

const CASE_FILTER = "under-investigation";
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
  onMergeTargets,
  onRefer,
  casesFor,
  onOpenCase
}) {
  const totalsEl = part(rootEl, "totals");
  const searchEl = part(rootEl, "search");
  const sortEl = part(rootEl, "sort");
  const bodyEl = part(rootEl, "body");
  const countEl = part(rootEl, "count");
  let records = [];
  let shown = "";
  const findByName = (name, except) => records.find((record) => record !== except && foldText(record.name) === foldText(name));

  async function reopenAfter(row, write) {
    const notice = await write();
    if (notice) return notice;
    const fresh = records.find((record) => record.id === row.id);
    if (fresh) openTarget(fresh);
    else dialog.close();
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
      grounds: getCodes().list("case_ground"),
      cases: casesFor(row),
      affiliation: row.affiliation && groupLink(row.affiliation),
      actions: {
        onUpdateTarget: (values) => reopenAfter(row, () => onUpdateTarget(row, values)),
        onAddEntry: (kind, text, details) => reopenAfter(row, () => onAddNote(row, text, kind, details)),
        onMerge(name) {
          const duplicate = findByName(name, row);
          if (!duplicate) throw new Error(foldText(name) === foldText(row.name) ? "Choose a different target file to merge." : "No target file has that name.");
          return reopenAfter(row, () => onMergeTargets(row, duplicate));
        },
        onRefer: (values) => reopenAfter(row, () => onRefer(row, values)),
        onOpenCase
      }
    }));
  }

  const targetLink = (row) => linkButton(row.name, `Open target file for ${row.name}`, () => openTarget(row));

  const lastTrace = (row) => row.traceNotes.at(-1)?.addedAt;
  const FILTERS = { "": () => true, [CASE_FILTER]: (row) => row.openCases.length > 0 };
  const inFilter = (row) => (FILTERS[shown] ?? ((record) => record.status === shown))(row);

  function chip(value, label, count, tone, tip) {
    const node = toned(button("", () => { shown = shown === value ? "" : value; renderRows(); }, "chip"), tone);
    node.append(compose("span", "", label), element("b", "", formatCount(count)));
    node.setAttribute("aria-pressed", String(shown === value));
    node.dataset.value = value;
    return describe(node, tip);
  }

  function renderChips() {
    const investigate = can("watchtower.investigate");
    const focused = totalsEl.contains(document.activeElement) ? document.activeElement.dataset.value : null;
    totalsEl.replaceChildren(
      chip("", "All targets", records.length),
      ...getStatuses().list.map((status) => chip(status.code, status.code, records.filter((row) => row.status === status.code).length, status.tone, status.description)),
      ...(investigate ? [chip(CASE_FILTER, portion("Under investigation", clearance("watchtower.investigate")), records.filter((row) => row.openCases.length).length, "case")] : [])
    );
    if (focused !== null) [...totalsEl.children].find((node) => node.dataset.value === focused)?.focus();
  }

  function renderRows() {
    const matches = textMatcher(searchEl.value);
    const rows = sortByControl(records.filter((row) => inFilter(row) && matches([row.name, row.affiliation, row.roleLabel, row.traces, row.status, ...underInvestigation(row.openCases), ...row.written.map((note) => note.text)])), sortEl.value, {
      numericFields: ["traces", "status", "last"],
      valueOf: { status: (row) => getStatuses().get(row.status)?.sort_order, last: (row) => Date.parse(lastTrace(row)) },
      tiebreak: (a, b) => compareText(a.name, b.name)
    });
    renderChips();
    countEl.textContent = rows.length === records.length ? "" : `Showing ${formatCount(rows.length)} of ${formatCount(records.length)}`;

    fillRows(bodyEl, rows.map((row) => {
      const tone = getStatuses().toneOf(row.status);
      const nameButton = targetLink(row);
      if (row.written.length) {
        const marker = element("span", "notes-marker", "*");
        marker.setAttribute("aria-hidden", "true");
        nameButton.append(marker);
      }
      const status = statusCell(row.status, tone);
      describe(status.firstChild, getStatuses().get(row.status)?.description);
      return toned(compose("tr", "", compose("td", "", nameButton, ...underInvestigation(row.openCases).map((label) => toned(element("small", "data-label", label), "case"))), compose("td", "", groupLink(row.affiliation ?? ""), row.role && element("small", "", row.roleLabel)), status, cell(formatCount(row.traces), "ledger-count"), cell(getWorldDateLabel(lastTrace(row), "—"), "ledger-fit")), tone);
    }), "No targets match.");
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
