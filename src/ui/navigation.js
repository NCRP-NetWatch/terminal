import { button, cell, classify, compose, element, fillGroups, groupHead, headRow, orEmpty, part, rowGroup, showOnly, toTop } from "./dom.js";
import { strictest } from "../rules/classification.js";
import { formatCount, inTabOrder } from "../rules/format.js";

const mark = (node, active) => {
  node.classList.toggle("active", active);
  node.setAttribute("aria-current", active ? "page" : "false");
};

export const shortCode = (code) => code.replace(/^NODE-/, "");

export function renderNavButtons(navEl, items, { activeId, onSelect }) {
  const tabs = inTabOrder(items).map((item) => {
    const node = button(item.label, () => {
      for (const tab of tabs) mark(tab.node, tab.node === node);
      onSelect(item.id);
    });
    if (item.code) node.prepend(element("small", "nav-code", `${shortCode(item.code)} `));
    if (item.icon) node.dataset.icon = item.icon;
    if (item.node) node.dataset.node = item.node;
    mark(node, item.id === activeId);
    return { node, row: item.row ?? 0 };
  });
  [navEl].flat().forEach((rowEl, row) => rowEl.replaceChildren(...tabs.filter((tab) => tab.row === row).map(({ node }) => node)));
}

export function focusPressed(root, index = -1) {
  const entry = [...root.querySelectorAll('[aria-pressed="true"]')].at(index);
  entry?.scrollIntoView({ block: "nearest" });
  entry?.focus({ preventScroll: true });
}

export function createPicker({ keyOf, onPick }) {
  let selected;
  let entries = [];
  const mark = () => entries.forEach(({ key, node }) => node.setAttribute("aria-pressed", String(key === selected)));

  function draw(rows, renderEntry) {
    const current = rows.find((row) => keyOf(row) === selected) ?? rows[0];
    if (current) selected = keyOf(current);
    entries = rows.map((row) => {
      const entry = { key: keyOf(row), node: renderEntry(row) };
      entry.node.addEventListener("click", () => {
        selected = entry.key;
        mark();
        onPick(row);
      });
      return entry;
    });
    mark();
    onPick(current);
    return entries.map(({ node }) => node);
  }

  function drawTable(tableEl, { head, groups, entry, cells, emptyText }) {
    tableEl.tHead.replaceChildren(headRow(head));
    const picks = draw(groups.flatMap(({ rows }) => rows), entry).values();
    fillGroups(tableEl, groups.map(({ label, rows }) => rowGroup({ label, count: formatCount(rows.length), columns: head.length }, rows.map((row) => compose("tr", "", cell(picks.next().value), ...cells(row))))), emptyText);
  }

  function drawList(listEl, { groups, entry, emptyText }) {
    const picks = draw(groups.flatMap(({ rows }) => rows), entry);
    let offset = 0;
    listEl.replaceChildren(...orEmpty(groups.map(({ rows, ...group }) => {
      const members = picks.slice(offset, offset + rows.length);
      offset += rows.length;
      return compose("div", "pick-list", groupHead({ ...group, count: formatCount(rows.length) }, "h3"), ...members);
    }), emptyText));
  }

  return { select: (key) => { selected = key; }, draw, drawTable, drawList };
}

export function createSortHead(rowEl, columns, onSort, first) {
  let order = first;
  let descending = false;
  const columnOf = () => columns.find(({ key }) => key === order);

  function sortBy(key) {
    descending = order === key && !descending;
    order = key;
    draw();
    onSort();
    rowEl.children[columns.indexOf(columnOf())].firstChild.focus();
  }

  function draw() {
    rowEl.replaceChildren(...columns.map(({ key, label, className, sort }) => {
      const th = Object.assign(element("th", className, sort ? button(label, () => sortBy(key), "sort-button") : label), { scope: "col" });
      if (sort) th.setAttribute("aria-sort", order !== key ? "none" : descending ? "descending" : "ascending");
      return th;
    }));
  }

  draw();
  return { compare: (a, b) => (descending ? -1 : 1) * columnOf().sort(a, b), reset() { order = first; descending = false; draw(); } };
}

let placement = () => undefined;
export const installPlacement = (provider) => { placement = provider; };

export function createSectionSwitcher({ sections, items, can, clearance, getCount = () => undefined, pendingIn = () => undefined, onShow, allowPlacement = true }) {
  let active;
  const rootEl = Object.values(sections)[0].parentElement;
  const placed = !allowPlacement || sections.documents ? [] : placement(rootEl) ?? [];
  for (const section of placed) sections[section.item.id] = section.el;
  const own = items.filter((item) => !item.node);
  const listed = () => [...own, ...placed.filter((entry) => entry.placed()).map((entry) => entry.item), ...items.filter((item) => item.node)];
  const held = (item) => [item.capability].flat().filter(can);
  const available = () => inTabOrder(listed().filter((item) => held(item).length));

  function select(id, page) {
    const options = available();
    const item = options.find((option) => option.id === id) ?? options[0];
    if (item?.id !== active) toTop();
    active = item?.id;
    showOnly(sections, active);
    if (item && !item.node && !item.group) classify(sections[active], item.marked ? null : strictest(held(item).map(clearance)));
    for (const section of placed) active === section.item.id ? section.show() : section.hide?.();
    onShow(active, page);
  }

  return {
    get active() {
      return active;
    },
    show(navEl, id = active, page) {
      const rows = [navEl].flat();
      const focused = rows.some((rowEl) => rowEl.contains(document.activeElement));
      select(id, page);
      renderNavButtons(navEl, available().map((item) => {
        const count = getCount(item.id) ?? pendingIn()?.[item.id];
        return { ...item, label: count ? `${item.label} (${formatCount(count)})` : item.label };
      }), { activeId: active, onSelect: select });
      if (focused) rows.map((rowEl) => rowEl.querySelector(".active")).find(Boolean)?.focus();
    },
    pages: () => available().filter((item) => !item.node && !item.group).map(({ id, label, starts = [] }) => ({ id, label, intro: sections[id].querySelector(":scope > .section-head > .intro")?.textContent, starts: starts.map(([name, capability, control]) => ({ label: name, capability, run: () => control && part(sections[id], control).click() })) })),
    pending: (counts) => available().map(({ id }) => ({ id, count: counts?.[id] })).filter(({ count }) => count),
    reset() {
      active = undefined;
      placed.forEach((entry) => entry.reset());
      showOnly(sections);
    }
  };
}
