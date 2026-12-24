import { button, cell, compose, element, fillGroups, flagSpec, flagTags, linkButton, rowGroup, tag, toned } from "./dom.js";
import { renderNavButtons, shortCode } from "./navigation.js";
import { NODES, hostOf } from "../access.js";
import { getRankTone } from "../badges/badges.js";
import { compareText, formatCount, personLabel, textMatcher } from "../rules/format.js";
import { vacantPosts } from "../rules/roster.js";

const sortedFlags = (flags) => [...flags].sort((a, b) => !flagSpec(a).tone - !flagSpec(b).tone || compareText(a, b));
const nodeOf = (id) => NODES.find((node) => node.id === id);
const blank = () => element("span", "data-label", "—");
const subnodeMark = ({ icon, title }) => { const node = element("span", "roster-place", title); node.dataset.icon = icon; return node; };

const GROUPS = [
  ...NODES.filter((node) => !node.parent).map(({ id, icon, code, title }) => ({ id, icon, code: shortCode(code), label: title })),
  { id: "unsorted", icon: "personnel", label: "Unsorted" },
  { id: "staff", icon: "personnel", label: "NCRP Staff" },
  { id: "external", icon: "commission", label: "NCPD" },
  { id: "unranked", icon: "personnel", label: "Unassigned" },
  { id: "inactive", icon: "disconnect", label: "Inactive" }
];
const groupOf = (person) => person.active === false ? "inactive" : ["staff", "external"].includes(person.kind) ? person.kind : !person.rank ? "unranked" : person.home_node ?? "unsorted";
const toneOf = (person, badges) => person.active === false ? "neutral" : badges.some(({ tone }) => tone === "danger") ? "danger" : getRankTone(person.rank_key) === "warning" ? "warning" : undefined;
const vacancyTag = (post) => ({ label: `${[nodeOf(post.node)?.parent && nodeOf(post.node).title, post.label].filter(Boolean).join(" ")} vacant`, tone: "warning" });

export const ROSTER_COLUMNS = {
  agent: { label: "Agent", sort: (a, b) => compareText(personLabel(a.agent_name), personLabel(b.agent_name)), cell: (person, view) => {
    const name = personLabel(person.agent_name);
    return compose("td", "", compose("span", "ledger-name", element("strong", "", view.onOpen && view.canOpen(person) ? linkButton(name, `Open ${name}`, () => view.onOpen(person)) : name)), ...view.badges(person).map((spec) => compose("span", "", " ", tag(spec))));
  } },
  rank: { label: "Rank", className: "roster-rank", sort: (a, b) => (b.level ?? -1) - (a.level ?? -1), cell: (person) => cell(person.rank || "Unassigned") },
  subnode: { label: "SUBNODE", sort: (a, b) => compareText(nodeOf(a.subnode_assignment)?.title ?? "~", nodeOf(b.subnode_assignment)?.title ?? "~"), cell: (person) => cell(nodeOf(person.subnode_assignment) ? subnodeMark(nodeOf(person.subnode_assignment)) : blank()) },
  flags: { label: "Flags", className: "roster-wrap", cell: (person) => cell(person.flags?.length ? flagTags(sortedFlags(person.flags)) : blank()) }
};

export function createRosterView({ label, columns, rows: initial = [], grouped = true, search, posts = () => [], onOpen, canOpen = () => true, badges = () => [], emptyText = "No agents recorded.", searchFields = (person) => [person.agent_name, person.rank, nodeOf(person.home_node)?.title, nodeOf(person.subnode_assignment)?.title, ...(person.flags ?? [])] }) {
  const specs = columns.map((column) => typeof column === "string" ? { key: column, ...ROSTER_COLUMNS[column] } : column);
  const view = { onOpen, canOpen, badges };
  const headEl = element("tr");
  const tabsEl = element("nav", "sub-nav");
  const searchEl = Object.assign(element("input", "field-search"), { type: "search", name: `${label.toLowerCase().replace(/\W+/g, "_")}_search`, autocomplete: "off", placeholder: search ?? "" });
  const countEl = element("span", "data-label");
  let rows = initial;
  let shown = "";
  let order = "rank";
  let descending = false;
  searchEl.setAttribute("aria-label", `Search ${label}`);
  tabsEl.setAttribute("aria-label", `Filter ${label}`);

  const table = compose("table", "", compose("thead", "", headEl));
  table.setAttribute("aria-label", label);
  const el = compose("div", "agent-roster", search && compose("div", "filter-bar", grouped && tabsEl, searchEl, countEl), compose("div", "table-wrap roster", table));

  const inPlace = (id) => (person) => groupOf(person) === id || person.subnode_assignment === id;

  function drawTabs() {
    const tabs = [...GROUPS, ...NODES.filter((node) => node.parent).map(({ id, icon, title }) => ({ id, icon, label: title, node: id }))]
      .map(({ id, icon, code, label: name, node = code && id }) => ({ id, icon, node, name, count: rows.filter(inPlace(id)).length })).filter(({ count }) => count);
    if (!tabs.some(({ id }) => id === shown)) shown = "";
    renderNavButtons(tabsEl, [{ id: "", lead: true, icon: "personnel", name: "All", count: rows.length }, ...tabs].map(({ name, count, ...tab }) => ({ ...tab, label: `${name} (${formatCount(count)})` })), { activeId: shown, onSelect: (id) => { shown = id; draw(); } });
  }

  function drawHead() {
    headEl.replaceChildren(...specs.map((spec) => {
      const th = Object.assign(element("th", spec.className), { scope: "col" });
      if (!spec.sort) th.textContent = spec.label;
      else {
        const active = order === spec.key;
        th.append(button(spec.label, () => { descending = active && !descending; order = spec.key; draw(); headEl.children[specs.indexOf(spec)].firstChild.focus(); }, "sort-button"));
        th.setAttribute("aria-sort", active ? (descending ? "descending" : "ascending") : "none");
      }
      return th;
    }));
  }

  const row = (person) => toned(compose("tr", "", ...specs.map((spec) => {
    const td = spec.cell(person, view);
    if (spec.className) td.className = spec.className;
    return td;
  })), toneOf(person, badges(person)));

  function draw() {
    drawHead();
    const matches = textMatcher(searchEl.value);
    const by = specs.find((spec) => spec.key === order).sort;
    const visible = rows.filter((person) => (!shown || inPlace(shown)(person)) && matches(searchFields(person))).sort((a, b) => (descending ? by(b, a) : by(a, b)) || ROSTER_COLUMNS.rank.sort(a, b) || ROSTER_COLUMNS.agent.sort(a, b));
    const whole = visible.length === rows.length;
    const vacant = vacantPosts(posts(), rows);
    const members = Map.groupBy(visible, groupOf);
    const groups = GROUPS.map((group) => ({ ...group, people: members.get(group.id) ?? [], marks: vacant.filter((post) => hostOf(post.node) === group.id).map(vacancyTag) })).filter(({ people, marks }) => people.length || (whole && rows.length && marks.length));
    countEl.textContent = whole ? "" : `Showing ${formatCount(visible.length)} of ${formatCount(rows.length)}`;
    fillGroups(table, !grouped && visible.length ? [compose("tbody", "", ...visible.map(row))] : groups.map(({ icon, code, label: name, people, marks }) => rowGroup({ icon, marks, label: compose("span", "", code && element("small", "nav-code", `${code} `), name), count: formatCount(people.length), columns: specs.length }, people.map(row))), rows.length ? "No agents match." : emptyText);
  }

  const render = () => { if (search && grouped) drawTabs(); draw(); };
  searchEl.addEventListener("input", draw);
  render();

  return {
    el,
    setRows(next) { rows = next; render(); },
    reset() { rows = []; shown = ""; searchEl.value = ""; render(); }
  };
}
