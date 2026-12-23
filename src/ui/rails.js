import { button, compose } from "./dom.js";

const storageKey = (key) => `netwatch:rail:${key}`;
function stored(key) {
  try {
    return localStorage.getItem(storageKey(key)) === "1";
  } catch {
    return false;
  }
}
const toggleFor = () => button("", null, "rail-toggle");

function setRail(railEl, collapsed) {
  const { label, side } = railEl.dataset;
  const text = `${collapsed ? "Show" : "Hide"} ${label}`;
  railEl.toggleAttribute("data-collapsed", collapsed);
  const toggle = railEl.querySelector(":scope > .rail-toggle");
  toggle.textContent = collapsed === (side === "right") ? `‹ ${collapsed ? label : "Hide"}` : `${collapsed ? label : "Hide"} ›`;
  toggle.setAttribute("aria-expanded", String(!collapsed));
  toggle.setAttribute("aria-label", text);
  toggle.dataset.hint = text;
}

export function rail({ key, label }, className, ...children) {
  const node = compose("aside", `rail ${className}`, toggleFor(), ...children);
  Object.assign(node.dataset, { rail: key, label });
  setRail(node, stored(key));
  return node;
}

export function installRails() {
  for (const node of document.querySelectorAll(".rail[data-rail]")) {
    if (!node.querySelector(":scope > .rail-toggle")) node.prepend(toggleFor());
    setRail(node, stored(node.dataset.rail));
  }
  document.addEventListener("click", (event) => {
    const toggle = event.target.closest?.(".rail-toggle");
    if (!toggle) return;
    const node = toggle.closest(".rail");
    const collapsed = !node.hasAttribute("data-collapsed");
    for (const same of document.querySelectorAll(`.rail[data-rail="${node.dataset.rail}"]`)) setRail(same, collapsed);
    try {
      localStorage.setItem(storageKey(node.dataset.rail), collapsed ? "1" : "");
    } catch (error) {
      console.error(error);
    }
  });
}
