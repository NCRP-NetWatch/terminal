import { getWorldDateLabel, getWorldTimeLabel } from "../rules/dates.js";
import { plural } from "../rules/format.js";

export function part(root, name) {
  return root.querySelector(`[data-part="${name}"]`);
}

export function sectionsOf(root) {
  return Object.fromEntries([...root.querySelectorAll(":scope > [data-section]")].map((el) => [el.dataset.section, el]));
}

export function showOnly(sections, activeId) {
  for (const [id, el] of Object.entries(sections)) el.hidden = id !== activeId;
}

export function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content instanceof Node) node.append(content);
  else if (content !== undefined) node.textContent = content;
  return node;
}

export function compose(tag, className, ...children) {
  const node = element(tag, className);
  node.append(...children.filter((child) => child || child === 0));
  return node;
}

export function named(tag, name, className, props) {
  const node = Object.assign(element(tag, className), props);
  node.dataset.part = name;
  return node;
}

export function cell(content, className) {
  return element("td", className, content);
}

const GRACE = 120;
export const lingers = (request) => Promise.race([request.then(() => false, () => false), new Promise((resolve) => setTimeout(resolve, GRACE, true))]);
export const toTop = () => scrollTo({ top: 0, behavior: "instant" });
export const writeTo = (node) => (text) => { node.textContent = text; };
export function statusLine() {
  const node = element("p", "status-line");
  node.setAttribute("role", "status");
  return node;
}
export const columnsOf = (table) => table.tHead.rows[0].cells.length;
export const noteRow = (text, columns) => element("tr", "", Object.assign(cell(text), { colSpan: columns }));
export const fillRows = (bodyEl, rows, emptyText) => bodyEl.replaceChildren(...(rows.length ? rows : [noteRow(emptyText, columnsOf(bodyEl.closest("table")))]));
export const fillGroups = (tableEl, groups, emptyText) => tableEl.replaceChildren(tableEl.tHead, ...(groups.length ? groups : [compose("tbody", "", noteRow(emptyText, columnsOf(tableEl)))]));
export const headRow = (labels) => compose("tr", "", ...labels.map((label) => Object.assign(element("th", "", label), { scope: "col" })));
export const tableWrap = (head, bodyEl) => compose("div", "table-wrap", compose("table", "", compose("thead", "", Array.isArray(head) ? headRow(head) : head), bodyEl));

export function dataTable(head, rows, { name, className, emptyText }) {
  const body = element("tbody");
  const wrap = tableWrap(head, body);
  if (className) wrap.classList.add(...className.split(" "));
  if (name) body.parentElement.setAttribute("aria-label", name);
  fillRows(body, rows, emptyText);
  return wrap;
}

export function groupHead({ label, count, icon, marks = [] }, tagName = "div") {
  const head = element(tagName, "group-head", label);
  if (icon) head.dataset.icon = icon;
  head.append(...marks.map((spec) => tag(spec)), element("span", "data-label", count));
  return head;
}

export const rowGroup = ({ columns, ...group }, rows) => compose("tbody", "", element("tr", "", Object.assign(element("th", "", groupHead(group)), { colSpan: columns, scope: "rowgroup" })), ...rows);
export const fillDays = (tableEl, rows, draw, emptyText, noun, at) => fillGroups(tableEl, [...Map.groupBy(rows, (row) => getWorldDateLabel(at(row)))].map(([label, day]) => rowGroup({ label, count: plural(day.length, ...noun), columns: columnsOf(tableEl) }, draw(day))), emptyText);
export const timeTag = (label, dateTime, className) => Object.assign(element("time", className, label), { dateTime });

export function toned(node, tone) {
  if (tone) node.dataset.tone = tone;
  else delete node.dataset.tone;
  return node;
}

export const actionCell = (record, actions) => cell(compose("div", "button-row", ...actions.map(([label, open]) => button(label, () => open(record)))));
export const statusCell = (label, tone) => cell(tag({ label, tone }));
export const logTimeCell = (stamp, tone) => toned(cell(timeTag(getWorldTimeLabel(stamp), stamp), "log-time"), tone);

export const countStrip = (counts, list) => list.replaceChildren(...counts.map(([label, value]) => compose("div", "stat", element("dt", "", label), element("dd", "", value))));

export function keyList(list, items) {
  list.replaceChildren(...items.map(({ term, description, tone, wide }) => {
    const item = element("div", wide ? "key-item key-wide" : "key-item");
    item.append(toned(element("dt", "", term), tone));
    if (description != null) item.append(element("dd", "", description));
    return item;
  }));
  return list;
}

export const readout = (items, className = "readout") => keyList(element("dl", className), items);

export function tag({ label, tone, visual, onClick, ariaLabel }, tagName = "span") {
  const node = onClick || tagName === "button" ? button("", onClick, "tag") : element(tagName, "tag");
  node.append(...[visual, label].filter(Boolean));
  if (ariaLabel) node.setAttribute("aria-label", ariaLabel);
  return toned(node, tone);
}

export const marking = (spec, onClick) => spec && Object.assign(tag({ label: spec.label, tone: spec.tone, onClick }), { title: spec.readers });
export const portion = (label, spec, within) => spec && spec.label !== within?.label ? compose("span", "", marking(spec), " ", label) : label;

const headingOf = (rootEl) => rootEl.querySelector(".section-head-title > h2");
export const kickerOf = (rootEl) => `${rootEl.closest("[data-title]").dataset.title} // ${headingOf(rootEl).textContent}`;

export function classify(rootEl, spec) {
  const titleEl = headingOf(rootEl);
  if (titleEl.previousElementSibling?.matches(".tag")) titleEl.previousElementSibling.remove();
  if (spec) titleEl.before(marking(spec));
}

export const tagList = (tags) => compose("ul", "tag-list", ...tags.map((spec) => tag(spec, "li")));
export const tagsOr = (tags) => tags.length ? tagList(tags) : element("span", "data-label", "None");

export const flagSpec = (label) => ({ label, tone: /^[0-9X]{2}-|^(ACTING )?SAC$/.test(label) ? "case" : undefined });
export const flagTags = (flags) => tagList(flags.map(flagSpec));

export function button(text, onClick, className = "") {
  const node = element("button", className, text);
  node.type = "button";
  if (onClick) node.addEventListener("click", onClick);
  return node;
}

export const submitButton = (text) => Object.assign(button(text, null, "button-primary"), { type: "submit" });

export function linkButton(text, ariaLabel, onClick) {
  const node = button(text, onClick, "link-button");
  node.setAttribute("aria-label", ariaLabel);
  return node;
}

export function fillDatalist(listEl, values) {
  listEl.replaceChildren(...values.map((value) => new Option("", value)));
}

export function itemVisual({ image, icon }) {
  const node = element(image ? "img" : "span", "item-visual");
  if (image) Object.assign(node, { src: image, alt: "" });
  else node.dataset.icon = icon;
  node.setAttribute("aria-hidden", "true");
  return node;
}

export function stage({ title, meta, code, visual, variant }) {
  const node = compose("figure", "stage", visual, title && compose("figcaption", "stage-title", element("strong", "", title), meta && element("span", "", meta)), code && element("span", "stage-code", code));
  if (variant) node.dataset.variant = variant;
  return node;
}

export const sheetHead = (code, title, ...extra) => compose("header", "sheet-head", element("span", "data-label", code), element("h3", "", title), ...extra);
export const stamp = ({ label, tone }) => toned(element("span", "stamp", label), tone);
export const recordHead = ({ icon, kicker, title, code, meta, mark }) => compose("header", "record-head", itemVisual({ icon }), compose("div", "record-title", element("p", "kicker", `NETWATCH // ${kicker}`), element("h3", "", title)), compose("div", "record-ref", code && element("b", "", code), meta && element("span", "data-label", meta)), mark && stamp(mark));
export const stepLine = (title, detail, tone, actions, note) => toned(compose("div", "next-step", compose("div", "stack", title, element("span", "data-label", detail), note && element("p", "form-note", note)), ...actions.map(([label, run, className = ""]) => button(label, run, className))), tone);

export function phases(steps, current) {
  const at = steps.findIndex((step) => step.value === current);
  return compose("ol", "phases", ...steps.map((step, index) => {
    const node = toned(element("li", "", step.label), index === at ? step.tone : undefined);
    if (index <= at) node.dataset.state = index === at ? "current" : "done";
    if (index === at) node.setAttribute("aria-current", "step");
    return node;
  }));
}
export const portrait = (image) => image ? [stage({ visual: itemVisual({ image }), variant: "art" })] : [];
export const orEmpty = (nodes, text) => nodes.length ? nodes : [stage({ visual: element("p", "intro", text), variant: "plan" })];
export const listOr = (rows, draw, emptyText) => rows.length ? draw(rows) : element("p", "form-note", emptyText);

export function slot({ title, meta, label, tone, visual, detail, count, total }) {
  const node = toned(button("", null, "slot"), tone);
  node.setAttribute("aria-label", label);
  node.append(compose("span", "slot-title", element("small", "data-label", meta), element("strong", "", title)), visual, detail, compose("span", "slot-count", element("b", "", count), total));
  return node;
}

export function codedPick({ title, detail, code, tone }) {
  const node = toned(button("", null, "pick"), tone);
  node.append(compose("span", "pick-name", element("strong", "", title), element("span", "data-label", detail)), element("span", "pick-code", `[${code}]`));
  return node;
}

export function pick(title, detail, lead) {
  const node = button("", null, "pick");
  node.append(...[lead, element("strong", "", title), element("span", "data-label", detail)].filter(Boolean));
  return node;
}

export function gauge(value, max) {
  const node = element("span", "gauge");
  node.style.setProperty("--fill", `${max ? Math.min(value / max, 1) * 100 : 0}%`);
  node.dataset.empty = String(!max);
  return node;
}

export const meter = (value, max) => compose("span", "meter", gauge(value, max), element("b", "", String(value)));

export function blockHeading(label, ...actions) {
  const head = element("h4", "block-heading", label);
  const shown = actions.filter(Boolean);
  return shown.length ? compose("div", "stat-row", head, ...shown.map(([text, onClick, className]) => button(text, onClick, className))) : head;
}

export function checkItem({ id, text, done, disabled, note, tone, onToggle, action }) {
  const input = Object.assign(element("input"), { id, type: "checkbox", checked: done, disabled });
  input.addEventListener("change", () => onToggle(input.checked).catch(() => { input.checked = !input.checked; }));
  return compose("div", "objective", compose("label", "", input, ` ${text}`, toned(element("small", "data-label", note), tone)), action && button(...action));
}

export const actionBar = (actions) => actions.length ? [compose("div", "action-bar", ...actions.map((action) => action instanceof Node ? action : button(...action)))] : [];

export function card({ label, title, description, action, onClick }) {
  const node = button("", onClick, "node-card");
  if (label) node.append(element("span", "node-card-label", label));
  node.append(element("strong", "node-card-title", title));
  if (description) node.append(element("span", "node-card-description", description));
  if (action) node.append(element("span", "node-card-action", action));
  return node;
}
