import { compose, element } from "./dom.js";

const storageKey = (key) => `netwatch:rail:${key}`;
const stored = (key) => localStorage.getItem(storageKey(key)) === "1";

function toggleFor() {
  const node = element("button", "rail-toggle");
  node.type = "button";
  return node;
}

function setRail(railEl, collapsed) {
  const { label } = railEl.dataset;
  const text = `${collapsed ? "Show" : "Hide"} ${label}`;
  railEl.toggleAttribute("data-collapsed", collapsed);
  const toggle = railEl.querySelector(":scope > .rail-toggle");
  toggle.textContent = collapsed ? `${label} ›` : "‹ Hide";
  toggle.setAttribute("aria-expanded", String(!collapsed));
  toggle.setAttribute("aria-label", text);
  toggle.dataset.hint = text;
}

export function rail(key, label, className, ...children) {
  const node = compose("aside", `rail ${className}`, toggleFor(), ...children);
  Object.assign(node.dataset, { rail: key, label });
  setRail(node, stored(key));
  return node;
}

export function installRails(root = document) {
  for (const node of root.querySelectorAll(".rail[data-rail]")) {
    node.prepend(toggleFor());
    setRail(node, stored(node.dataset.rail));
  }
  root.addEventListener("click", (event) => {
    const toggle = event.target.closest?.(".rail-toggle");
    if (!toggle) return;
    const node = toggle.closest(".rail");
    const collapsed = !node.hasAttribute("data-collapsed");
    localStorage.setItem(storageKey(node.dataset.rail), collapsed ? "1" : "");
    for (const same of document.querySelectorAll(`.rail[data-rail="${node.dataset.rail}"]`)) setRail(same, collapsed);
  });
}
