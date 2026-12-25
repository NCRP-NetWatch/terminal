import { button, cell, classify, compose, element, fillGroups, groupHead, headRow, orEmpty, part, rowGroup, showOnly } from "./dom.js";
import { strictest } from "../rules/classification.js";
import { formatCount, inTabOrder } from "../rules/format.js";

const shell = { placed: () => [], changed() {} };
export const installShell = (hooks) => Object.assign(shell, hooks);

const records = new WeakMap();
export const keepRecord = (pageEl, holder, reveal = holder.select) => records.set(pageEl, { ...holder, reveal });
export const recordAt = (pageEl) => records.get(pageEl)?.record() ?? null;
export function selectRecord(pageEl, key) {
  if (String(recordAt(pageEl)?.key ?? "") !== String(key ?? "")) records.get(pageEl)?.[key === null ? "select" : "reveal"](key);
}
export const focusRecord = (pageEl) => records.get(pageEl)?.focus();
export const placeChanged = () => shell.changed();

export const shortCode = (code) => code.replace(/^NODE-/, "");

const STEPS = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export function renderViews(viewsEl, items, { activeId, onSelect }) {
  const focused = viewsEl.contains(document.activeElement);
  const tabs = inTabOrder(items).map(({ id, label, icon, count }) => {
    const node = button(count === undefined ? label : `${label} (${formatCount(count)})`, () => pick(id));
    node.setAttribute("role", "tab");
    if (icon) node.dataset.icon = icon;
    return { id, node };
  });
  const mark = (id) => {
    for (const tab of tabs) {
      tab.node.setAttribute("aria-selected", String(tab.id === id));
      tab.node.tabIndex = tab.id === id ? 0 : -1;
    }
  };
  function pick(id) {
    mark(id);
    onSelect(id);
  }
  viewsEl.setAttribute("role", "tablist");
  viewsEl.onkeydown = (event) => {
    const step = STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    const { id, node } = tabs[(tabs.findIndex((tab) => tab.node === event.target) + step + tabs.length) % tabs.length];
    node.focus();
    pick(id);
  };
  mark(tabs.some(({ id }) => id === activeId) ? activeId : tabs[0]?.id);
  viewsEl.replaceChildren(...tabs.map(({ node }) => node));
  if (focused) viewsEl.querySelector('[aria-selected="true"]')?.focus();
}

export function focusPressed(root, index = -1) {
  const entry = [...root.querySelectorAll('[aria-pressed="true"]')].at(index);
  entry?.scrollIntoView({ block: "nearest" });
  entry?.focus({ preventScroll: true });
}

export function createPicker({ keyOf, nameOf, onPick }) {
  let selected = null;
  let chosen = false;
  let shown;
  let entries = [];
  const holds = (row) => selected !== null && String(keyOf(row)) === String(selected);
  const mark = () => entries.forEach(({ row, node }) => node.setAttribute("aria-pressed", String(holds(row))));

  function draw(rows, renderEntry) {
    const held = rows.find(holds);
    shown = held ?? rows[0];
    if (shown) {
      chosen &&= Boolean(held);
      selected = keyOf(shown);
    }
    entries = rows.map((row) => {
      const node = renderEntry(row);
      node.addEventListener("click", () => {
        select(keyOf(row));
        shown = row;
        mark();
        onPick(row);
        shell.changed();
      });
      return { row, node };
    });
    mark();
    onPick(shown);
    shell.changed();
    return entries.map(({ node }) => node);
  }

  function select(key) {
    selected = key ?? null;
    chosen = selected !== null;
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

  const record = () => chosen ? { key: selected, label: shown && holds(shown) ? nameOf(shown) : "" } : null;

  function focus() {
    const node = entries.find(({ row }) => holds(row))?.node;
    node?.scrollIntoView({ block: "nearest" });
    node?.focus({ preventScroll: true });
  }

  return { select, record, focus, draw, drawTable, drawList };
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

export function createSectionSwitcher({ sections, items, inners = {}, can, clearance, pendingIn = () => undefined, onShow, onMissing, takesPlaced = true }) {
  let active;
  const placed = takesPlaced && !sections.documents ? shell.placed(Object.values(sections)[0].parentElement) : [];
  for (const section of placed) sections[section.item.id] = section.el;
  const innerOf = (id) => inners[id]?.nav;
  const held = (item) => [item.capability].flat().filter(can);
  const available = () => inTabOrder([...items, ...placed.filter((entry) => entry.placed()).map((entry) => entry.item)].filter((item) => held(item).length));
  const own = () => available().filter((item) => !item.inner);

  function find(id) {
    if (id && !sections[id]) onMissing?.(id);
    return sections[id];
  }

  function show(id = active, ...page) {
    find(id);
    const options = available();
    const item = options.find((option) => option.id === id) ?? options[0];
    active = item?.id;
    showOnly(sections, active);
    for (const [key, inner] of Object.entries(inners)) if (key !== active) inner.hide?.();
    if (item && !item.inner) classify(sections[active], item.marked ? null : strictest(held(item).map(clearance)));
    for (const section of placed) active === section.item.id ? section.show() : section.hide?.();
    innerOf(active)?.show(...page);
    onShow?.(active);
    shell.changed();
  }

  function groupsOf(item) {
    const head = { label: item.label, code: item.code, icon: item.icon, visual: item.visual };
    if (item.restricted && item.id !== active) return [{ ...head, path: [item.id], pages: [] }];
    return innerOf(item.id).groups().map((group, index) => ({ ...group, ...(!index && head), ...(group.path && { path: [item.id, ...group.path] }), pages: group.pages.map((page) => ({ ...page, path: [item.id, ...page.path], active: page.active && item.id === active })) }));
  }

  return {
    get active() { return active; },
    get page() { return innerOf(active)?.page ?? sections[active]; },
    path: () => [active, ...innerOf(active)?.path() ?? []].filter(Boolean),
    at(id, ...rest) {
      const section = find(id);
      return innerOf(id) ? innerOf(id).at(...rest) : section;
    },
    show,
    groups: () => [
      ...[...Map.groupBy([{}, ...own()], ({ within }) => within)].map(([group, pages]) => ({ ...group, pages: pages.filter(({ id }) => id).map(({ id, icon, label: name }) => ({ label: name, icon, count: pendingIn()?.[id], path: [id], active: id === active })) })),
      ...available().filter((item) => item.inner).flatMap(groupsOf)
    ],
    pages: () => available().flatMap((item) => {
      if (item.node) return [];
      if (item.inner) return innerOf(item.id).pages().map((page) => ({ ...page, within: item.label, path: [item.id, ...page.path] }));
      const { id, label, within, starts = [] } = item;
      return [{ label, within: within?.label, path: [id], intro: sections[id].querySelector(":scope > .section-head > .intro")?.textContent, starts: starts.map(([name, capability, control]) => ({ label: name, capability, run: () => control && part(sections[id], control).click() })) }];
    }),
    pending: (counts) => available().map(({ id }) => ({ id, count: counts?.[id] })).filter(({ count }) => count),
    reset() {
      active = undefined;
      placed.forEach((entry) => entry.reset());
      showOnly(sections);
    }
  };
}
