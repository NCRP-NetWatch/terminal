import { button } from "./dom.js";

const HEADING = ":scope > .section-head > .section-head-title > h2";
const nameOf = (el) => `${el.closest("[data-title]")?.dataset.title} › ${el.dataset.heading}`;
const pageKey = (name) => name.toUpperCase().split(/\s*[›>]\s*/, 2).join(" › ").trim();
const pagesNow = () => [...document.querySelectorAll("[data-section][data-heading]")].filter((el) => el.closest("[data-title]"));

export const ANY_NODE = "ANY NODE";
export const pageName = nameOf;
export const covers = (place, el) => [pageKey(nameOf(el)), `${ANY_NODE} › ${el.dataset.heading}`].includes(pageKey(place));

export function pageTarget(place) {
  const el = pagesNow().find((page) => pageKey(nameOf(page)) === pageKey(place));
  if (!el) return null;
  const node = el.closest("[data-title]").id.replace(/View$/, "");
  return node === "collator" ? ["command", node, el.dataset.section] : [node, el.dataset.section];
}

export function syncGuides(shown, open) {
  for (const old of document.querySelectorAll(".guide-button")) old.remove();
  if (!shown) return;
  for (const el of pagesNow()) {
    const heading = el.querySelector(HEADING);
    if (!heading || el.dataset.section === "manuals" || el.closest("#warrenView")) continue;
    const node = button("", () => open(el), "lists-button guide-button");
    node.dataset.icon = "instruction";
    node.title = `How to use ${heading.textContent}`;
    node.setAttribute("aria-label", node.title);
    heading.after(node);
  }
}
