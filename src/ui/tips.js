import { button, element } from "./dom.js";
import { linkRefs } from "./refs.js";

const GAP = 6;

export function describe(node, text) {
  if (!text) return node;
  node.dataset.hint = text;
  node.setAttribute("aria-description", text);
  return node;
}

export function installTips() {
  const tip = element("div", "tip");
  tip.setAttribute("role", "tooltip");
  tip.popover = "manual";
  document.body.append(tip);
  let shown = null;
  const hide = () => { shown = null; tip.hidePopover(); };

  function show(event) {
    const target = event.target.closest?.("[data-hint]");
    if (target && target === shown) return;
    hide();
    if (!target?.dataset.hint) return;
    shown = target;
    tip.textContent = target.dataset.hint;
    tip.style.inset = "0 auto auto 0";
    tip.showPopover();
    const box = target.getBoundingClientRect();
    const below = box.bottom + GAP + tip.offsetHeight <= innerHeight;
    tip.style.left = `${Math.max(GAP, Math.min(box.left, innerWidth - tip.offsetWidth - GAP))}px`;
    tip.style.top = `${below ? box.bottom + GAP : box.top - GAP - tip.offsetHeight}px`;
  }

  document.addEventListener("pointerover", show);
  document.addEventListener("focusin", show);
  document.addEventListener("pointerout", (event) => { if (!event.relatedTarget?.closest?.("[data-hint]")) hide(); });
  document.addEventListener("focusout", hide);
  addEventListener("scroll", hide, true);
}

export function installIntros(refs) {
  const toggles = new Map();
  const fit = (intro) => {
    if (refs()) linkRefs(intro);
    toggles.get(intro).hidden = !intro.hasAttribute("data-open") && intro.scrollHeight <= intro.clientHeight + 1;
  };
  const resized = new ResizeObserver((entries) => entries.forEach(({ target }) => fit(target)));
  const edited = new MutationObserver((records) => new Set(records.map(({ target }) => target.closest?.(".intro") ?? target.parentElement?.closest(".intro")).filter(Boolean)).forEach(fit));
  for (const intro of document.querySelectorAll(".section-head > .intro")) {
    const toggle = button("More", () => {
      const open = intro.toggleAttribute("data-open");
      toggle.textContent = open ? "Less" : "More";
      toggle.setAttribute("aria-expanded", String(open));
    }, "link-button intro-toggle");
    toggle.setAttribute("aria-expanded", "false");
    toggles.set(intro, toggle);
    intro.after(toggle);
    resized.observe(intro);
    edited.observe(intro, { childList: true, characterData: true, subtree: true });
    fit(intro);
  }
}
