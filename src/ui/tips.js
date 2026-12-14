import { element } from "./dom.js";

const GAP = 6;

export function describe(node, text) {
  if (!text) return node;
  node.dataset.hint = text;
  node.setAttribute("aria-description", text);
  return node;
}

export function installTips(root = document) {
  const tip = element("div", "tip");
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  const hide = () => { tip.hidden = true; };

  function show(event) {
    const target = event.target.closest?.("[data-hint]");
    if (!target?.dataset.hint) return hide();
    (target.closest("dialog") ?? document.body).append(tip);
    tip.textContent = target.dataset.hint;
    tip.hidden = false;
    const box = target.getBoundingClientRect();
    const below = box.bottom + GAP + tip.offsetHeight <= innerHeight;
    tip.style.left = `${Math.max(GAP, Math.min(box.left, innerWidth - tip.offsetWidth - GAP))}px`;
    tip.style.top = `${below ? box.bottom + GAP : box.top - GAP - tip.offsetHeight}px`;
  }

  root.addEventListener("pointerover", show);
  root.addEventListener("focusin", show);
  root.addEventListener("pointerout", (event) => { if (!event.relatedTarget?.closest?.("[data-hint]")) hide(); });
  root.addEventListener("focusout", hide);
  addEventListener("scroll", hide, true);
}
