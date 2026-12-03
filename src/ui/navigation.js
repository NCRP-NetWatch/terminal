import { button, showOnly } from "./dom.js";
import { compareText } from "../rules/format.js";

const mark = (node, active) => {
  node.classList.toggle("active", active);
  node.setAttribute("aria-current", active ? "page" : "false");
};

export function renderNavButtons(navEl, items, { activeId, onSelect }) {
  navEl.replaceChildren(...items.map((item) => {
    const node = button(item.label, () => {
      for (const sibling of navEl.children) mark(sibling, sibling === node);
      onSelect(item.id);
    });
    if (item.icon) node.dataset.icon = item.icon;
    mark(node, item.id === activeId);
    return node;
  }));
}

export function createSectionSwitcher({ sections, items, can = () => true, getCount = () => 0, getStats = () => [], onShow }) {
  let active;
  const available = () => items.filter((item) => !item.capability || [item.capability].flat().some(can)).sort((a, b) => compareText(a.label, b.label));

  function select(id) {
    const options = available();
    active = options.some((item) => item.id === id) ? id : options[0]?.id;
    showOnly(sections, active);
    onShow?.(active);
  }

  return {
    get active() {
      return active;
    },
    show(navEl, id = active) {
      const focused = navEl.contains(document.activeElement);
      select(id);
      renderNavButtons(navEl, available().map((item) => ({ ...item, label: `${item.label}${getCount(item.id) ? ` (${getCount(item.id)})` : ""}` })), { activeId: active, onSelect: select });
      if (focused) navEl.querySelector(".active")?.focus();
    },
    floors: () => available().map(({ id, icon, label, stat }) => ({
      id,
      icon,
      label,
      reading: stat && getStats(id).find(([name]) => name === stat),
      waiting: getCount(id)
    })),
    reset() {
      active = undefined;
      showOnly(sections);
    }
  };
}
