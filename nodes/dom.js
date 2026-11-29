export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function cell(text, className) {
  return element("td", className, text);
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

export function card({ label, title, description, action, onClick }) {
  const node = button("", onClick, "node-card");
  if (label) node.append(element("span", "node-card-label", label));
  node.append(element("strong", "node-card-title", title));
  if (description) node.append(element("span", "node-card-description", description));
  if (action) node.append(element("span", "node-card-action", action));
  return node;
}
