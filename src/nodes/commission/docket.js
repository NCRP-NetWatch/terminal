import { getRelativeLabel, getWorldDateLabel, getWorldDateTimeLabel } from "../../rules/dates.js";
import { DOCKET_VIEWS, docketGroups, docketRows } from "../../rules/commission.js";
import { formatCount, noneShown, textMatcher } from "../../rules/format.js";
import { cell, columnsOf, compose, countStrip, element, fillGroups, linkButton, part, rowGroup, toned } from "../../ui/dom.js";
import { setOptions } from "../../ui/fields.js";

export function createDocket({ rootEl, getAccess, sources, openRecord }) {
  const searchEl = part(rootEl, "search");
  const viewEl = part(rootEl, "view");
  const tableEl = part(rootEl, "list");

  function draw(row, tone) {
    const due = row.due ? compose("div", "ledger-name", element("strong", "", getRelativeLabel(row.due)), element("small", "", row.due.length === 10 ? getWorldDateLabel(row.due) : getWorldDateTimeLabel(row.due))) : "—";
    return compose("tr", "",
      toned(cell(due, "docket-due"), tone),
      cell(compose("div", "ledger-name", element("strong", "", linkButton(row.title ?? "Former agent", `Open ${row.code}`, () => openRecord(row.id, "commission", row.section))), element("small", "", `${row.code} · ${row.kind}`))),
      cell(row.state ? compose("div", "ledger-name", element("span", "", row.next), element("small", "", row.state)) : row.next),
      cell(row.name ?? "Unassigned"),
      cell(getWorldDateLabel(row.since)));
  }

  function render() {
    const { userId } = getAccess();
    const { notice, ...lists } = sources();
    const rows = docketRows(lists);
    const matches = textMatcher(searchEl.value);
    const groups = docketGroups(rows);
    countStrip([...groups.slice(0, 2).map((group) => [group.label, group.rows.length]), ["Assigned to me", rows.filter((row) => row.holder === userId).length], ["Unassigned", rows.filter(DOCKET_VIEWS[2].match).length]], part(rootEl, "stats"));
    const view = DOCKET_VIEWS[Number(viewEl.value)];
    const keep = new Set(rows.filter((row) => view.match(row, userId) && matches([row.code, row.title, row.next, row.state, row.name, row.kind])));
    const shown = groups.map((group, index) => ({ ...group, tone: ["danger", "warning"][index], rows: group.rows.filter((row) => keep.has(row)) })).filter((group) => group.rows.length);
    fillGroups(tableEl, shown.map(({ label, rows: members, tone }) => rowGroup({ label, count: formatCount(members.length), columns: columnsOf(tableEl) }, members.map((row) => draw(row, tone)))), rows.length ? noneShown("entries", rows.length) : notice || "Nothing awaits action.");
  }

  setOptions(viewEl, DOCKET_VIEWS.map(({ label }, index) => ({ label, value: String(index) })));
  viewEl.addEventListener("input", render);
  searchEl.addEventListener("input", render);
  return { render, reset() { viewEl.value = "0"; searchEl.value = ""; render(); } };
}
