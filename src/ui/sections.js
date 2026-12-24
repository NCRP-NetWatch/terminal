import { compose, element, named } from "./dom.js";

const ACTIONS = "button, [data-part='actions'], [data-part='tools']";

let drawn = 0;
const keyed = (node, key) => { if (key) node.dataset.text = key; return node; };

function journalOf(label) {
  const rail = compose("div", "rail", named("div", "list", "journal-list"));
  Object.assign(rail.dataset, { rail: label.replaceAll(" ", "-"), label });
  return compose("div", "journal", rail, named("article", "detail", "panel stack record", { hidden: true }));
}

export function drawSection(node) {
  const { section, heading, wording, intro, stats, search, show, add, status, journal } = node.dataset;
  const has = (value) => value !== undefined;
  const titleEl = keyed(Object.assign(element("h2", "node-title", heading), { id: `sectionTitle${++drawn}` }), wording);
  const extras = [...node.querySelectorAll(":scope > [data-bar]")];
  const bar = [
    ...extras.filter((el) => el.matches(".views")),
    has(search) && named("input", "search", "field-search", { type: "search", name: `${section}_search`, autocomplete: "off", placeholder: search, ariaLabel: `Search ${(heading ?? "records").toLowerCase()}` }),
    has(show) && compose("label", "", "Show ", named("select", "view", "field-compact", { name: `${section}_view`, autocomplete: "off" })),
    ...extras.filter((el) => !el.matches(`.views, ${ACTIONS}`)),
    compose("div", "button-row", ...extras.filter((el) => el.matches(ACTIONS)), has(add) && named("button", "add", "button-primary", { type: "button", textContent: add, hidden: true }))
  ].filter(Boolean);
  node.setAttribute("aria-labelledby", titleEl.id);
  node.prepend(...[
    compose("div", "section-head", compose("div", "section-head-title", titleEl), has(intro) && (intro ? keyed(element("p", "intro"), intro) : named("p", "intro", "intro")), has(stats) && named("dl", "stats", "stat-strip", { ariaLive: "polite" })),
    (extras.length > 0 || [search, show, add].some(has)) && compose("div", "filter-bar", ...bar),
    has(status) && compose("div", "stat-row", named("p", "status", "status-line", { role: "status" }))
  ].filter(Boolean));
  if (has(journal)) node.append(journalOf(journal));
  return node;
}

export function createSection(options, ...children) {
  const node = compose("section", "", ...children);
  Object.assign(node.dataset, options);
  node.hidden = true;
  return drawSection(node);
}
