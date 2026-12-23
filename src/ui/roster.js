import { button, cell, compose, element, linkButton, noteRow, tag, tagList } from "./dom.js";
import { NODES } from "../access.js";
import { compareText, formatCount, personLabel, textMatcher } from "../rules/format.js";

const flagOrder = (flag) => /^[0-9X]{2}-/.test(flag) ? 0 : flag === "ACTING SAC" ? 0 : 1;
const sortedFlags = (flags = []) => [...flags].sort((a, b) => flagOrder(a) - flagOrder(b) || compareText(a, b));
const nodeName = (id) => NODES.find((node) => node.id === id)?.title ?? "Unsorted";
const nodeTag = (id) => id ? tag({ label: nodeName(id), tone: "case" }) : element("span", "data-label", "—");

export const rosterFlags = (flags) => flags?.length ? compose("span", "roster-flags", tagList(sortedFlags(flags).map((label) => ({ label, tone: "case" })))) : element("span", "data-label", "—");

export const ROSTER_COLUMNS = {
  agent: { label: "Agent", sort: (a, b) => compareText(personLabel(a.agent_name), personLabel(b.agent_name)), cell: (person, view) => {
    const name = view.onOpen && view.canOpen(person) ? linkButton(personLabel(person.agent_name), `Open ${personLabel(person.agent_name)}`, () => view.onOpen(person)) : element("strong", "", personLabel(person.agent_name));
    return compose("td", "", compose("span", "ledger-name", name), ...view.badges(person).map((spec) => compose("span", "", " ", tag(spec))));
  } },
  rank: { label: "Rank", sort: (a, b) => (b.level ?? -1) - (a.level ?? -1), cell: (person) => cell(person.rank || "Unassigned") },
  node: { label: "NODE", sort: (a, b) => compareText(nodeName(a.home_node), nodeName(b.home_node)), cell: (person) => cell(person.kind === "ncfo" ? nodeTag(person.home_node) : "—") },
  subnode: { label: "SUBNODE", cell: (person) => cell(nodeTag(person.subnode_assignment)) },
  flags: { label: "Flags", className: "roster-wrap", cell: (person) => cell(rosterFlags(person.flags)) }
};

export function createRosterView({ label, columns, rows: initial = [], filters = [], search = false, sort = "rank", onOpen, canOpen = () => true, badges = () => [], emptyText = "No agents recorded.", searchFields = (person) => [person.agent_name, person.rank, ...(person.flags ?? [])] }) {
  const specs = columns.map((column) => typeof column === "string" ? { key: column, ...ROSTER_COLUMNS[column] } : column);
  const view = { onOpen, canOpen, badges };
  const bodyEl = element("tbody");
  const headEl = element("tr");
  const chipsEl = element("div", "chip-row");
  const searchEl = Object.assign(element("input", "field-search"), { type: "search", name: `${label.toLowerCase().replace(/\W+/g, "_")}_search`, autocomplete: "off", placeholder: "Search agent, rank, or flag…" });
  const countEl = element("span", "data-label");
  let rows = initial;
  let shown = "";
  let order = sort;
  let descending = false;
  searchEl.setAttribute("aria-label", `Search ${label}`);
  chipsEl.setAttribute("role", "group");
  chipsEl.setAttribute("aria-label", `Filter ${label}`);

  const table = compose("table", "", compose("thead", "", headEl), bodyEl);
  table.setAttribute("aria-label", label);
  const el = compose("div", "stack agent-roster",
    (search || filters.length > 0) && compose("div", "filter-bar", search && searchEl, countEl),
    filters.length > 0 && chipsEl,
    compose("div", "table-wrap roster", table)
  );

  const FILTERS = {
    node: () => NODES.filter((node) => rows.some((person) => [person.home_node, person.subnode_assignment].includes(node.id))).map((node) => ({ value: node.id, label: node.title, match: (person) => [person.home_node, person.subnode_assignment].includes(node.id) })),
    rank: () => [...new Set(rows.map((person) => person.rank).filter(Boolean))].map((rank) => ({ value: rank, label: rank, match: (person) => person.rank === rank }))
  };
  const choices = () => filters.flatMap((name) => typeof name === "string" ? FILTERS[name]() : name.choices(rows));

  function renderHead() {
    headEl.replaceChildren(...specs.map((spec) => {
      const th = Object.assign(element("th"), { scope: "col" });
      if (!spec.sort) th.textContent = spec.label;
      else {
        const active = order === spec.key;
        th.append(button(spec.label, () => { descending = active ? !descending : false; order = spec.key; render(); }, "sort-button"));
        th.setAttribute("aria-sort", active ? (descending ? "descending" : "ascending") : "none");
      }
      if (spec.className) th.className = spec.className;
      return th;
    }));
  }

  function renderChips(options) {
    if (!filters.length) return;
    if (shown && !options.some((option) => option.value === shown)) shown = "";
    const chip = (value, text, count) => {
      const node = tag({ label: `${text} (${formatCount(count)})`, tone: value ? "case" : undefined, onClick: () => { shown = shown === value ? "" : value; render(); } });
      node.setAttribute("aria-pressed", String(shown === value));
      return node;
    };
    chipsEl.replaceChildren(chip("", "All", rows.length), ...options.map((option) => chip(option.value, option.label, rows.filter(option.match).length)));
  }

  function render() {
    const options = choices();
    renderChips(options);
    renderHead();
    const filter = options.find((option) => option.value === shown)?.match ?? (() => true);
    const matches = textMatcher(searchEl.value);
    const by = specs.find((spec) => spec.key === order)?.sort ?? ROSTER_COLUMNS.rank.sort;
    const visible = rows.filter((person) => filter(person) && matches(searchFields(person))).sort((a, b) => (descending ? by(b, a) : by(a, b)) || ROSTER_COLUMNS.rank.sort(a, b) || ROSTER_COLUMNS.agent.sort(a, b));
    countEl.textContent = visible.length === rows.length ? "" : `Showing ${formatCount(visible.length)} of ${formatCount(rows.length)}`;
    bodyEl.replaceChildren(...(visible.length ? visible.map((person) => compose("tr", "", ...specs.map((spec) => Object.assign(spec.cell(person, view), spec.className && { className: spec.className })))) : [noteRow(rows.length ? "No agents match." : emptyText, specs.length)]));
  }

  searchEl.addEventListener("input", render);
  render();

  return {
    el,
    rows: () => rows,
    setRows(next) { rows = next; render(); },
    reset() { rows = []; shown = ""; searchEl.value = ""; render(); },
    render
  };
}
