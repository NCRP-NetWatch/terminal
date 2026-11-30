export function part(root, name) {
  return root.querySelector(`[data-part="${name}"]`);
}

export function sectionsOf(root) {
  return Object.fromEntries([...root.querySelectorAll("[data-section]")].map((el) => [el.dataset.section, el]));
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

export function cell(content, className) {
  return element("td", className, content);
}

export function emptyRow(bodyEl, text) {
  const empty = cell(text);
  empty.colSpan = bodyEl.closest("table").tHead.rows[0].cells.length;
  bodyEl.replaceChildren(element("tr", "", empty));
}

export function toned(node, tone) {
  if (tone) node.dataset.tone = tone;
  return node;
}

export function statList(stats, list = element("dl", "stat-strip")) {
  list.replaceChildren(...stats.map((stat) => {
    const item = element("div", "stat");
    const value = element("dd", "", stat.value);
    if (stat.meta) value.append(element("small", "", stat.meta));
    item.append(element("dt", "", stat.label), value);
    return item;
  }));
  return list;
}

export function keyList(list, items) {
  list.replaceChildren(...items.map(({ term, description, tone }) => {
    const item = element("div", "key-item");
    item.append(toned(element("dt", "", term), tone));
    if (description != null) item.append(element("dd", "", description));
    return item;
  }));
}

export function tagList(tags) {
  const list = element("ul", "tag-list");
  list.append(...tags.map(({ label, tone, title }) => {
    const item = toned(element("li", "tag", label), tone);
    if (title) item.title = title;
    return item;
  }));
  return list;
}

export function button(text, onClick, className = "") {
  const node = element("button", className, text);
  node.type = "button";
  if (onClick) node.addEventListener("click", onClick);
  return node;
}

export function linkButton(text, ariaLabel, onClick) {
  const node = button(text, onClick, "link-button");
  node.setAttribute("aria-label", ariaLabel);
  return node;
}

export function fillDatalist(listEl, values) {
  listEl.replaceChildren(...values.map((value) => new Option("", value)));
}

export function card({ label, title, description, action, icon, onClick }) {
  const node = button("", onClick, "node-card");
  if (icon) {
    const glyph = element("span", "node-card-icon");
    glyph.dataset.icon = icon;
    glyph.setAttribute("aria-hidden", "true");
    node.append(glyph);
  }
  if (label) node.append(element("span", "node-card-label", label));
  node.append(element("strong", "node-card-title", title));
  if (description) node.append(element("span", "node-card-description", description));
  if (action) node.append(element("span", "node-card-action", action));
  return node;
}
