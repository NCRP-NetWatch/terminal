import { actionBar, button, compose, element, itemVisual, linkButton, readout, tag, toned } from "./dom.js";
import { formatCount, plural } from "../rules/format.js";
import { centeredOn, neighbour, nodesIn, projectionOf, roomiest, routeBetween, structureOf } from "../rules/projection.js";
import { createCamera } from "./camera.js";
import { createDrawing, GLIDE } from "./drawing.js";
import { isCalm } from "./engine.js";

const NS = "http://www.w3.org/2000/svg";
const ENTRANCE = 60;
const GLIDERS = 260;
const WAVE = 360;
const EASE = "cubic-bezier(.215, .61, .355, 1)";
const STEP = 1.4;
const SETTLE = { over: 60, out: 110 };

const TRACES = {
  command: { label: "Chain of command", out: "Commands", into: "Answers to", inner: true, arrow: true },
  sequence: { label: "Sequence", out: "Leads to", into: "Follows", inner: true, arrow: true },
  assigned: { label: "Assigned" },
  associate: { label: "Associated" },
  suspected: { label: "Not confirmed" },
  shared: { label: "Named together" },
  former: { label: "Former" },
  allied: { label: "Allied", inner: true },
  hostile: { label: "Hostile" },
  strained: { label: "Rival" },
  depends: { label: "Depends on", out: "Depends on", into: "Needed by", arrow: true },
  cites: { label: "Refers to", out: "Refers to", into: "Referred to by", arrow: true }
};

const GLYPHS = {
  agent: "Agent", office: "Office", runner: "Target", organization: "Organization", case: "Case", mission: "Mission", place: "Location",
  item: "Equipment", paper: "Document", event: "Entry", program: "Program", relay: "Relay", open: "Open"
};

const polar = (r, turn) => [24 + r * Math.sin(turn * 2 * Math.PI), 24 - r * Math.cos(turn * 2 * Math.PI)].map((value) => value.toFixed(2)).join(" ");
const arcs = (r, count, gap, from = 0, to = count) => Array.from({ length: to - from }, (_, index) => {
  const turn = (from + index) / count + gap / 2;
  return `M${polar(r, turn)}A${r} ${r} 0 0 1 ${polar(r, turn + 1 / count - gap)}`;
}).join("");
const circle = (r) => `M${24 - r} 24A${r} ${r} 0 1 1 ${24 + r} 24A${r} ${r} 0 1 1 ${24 - r} 24Z`;

const SHAPES = {
  agent: ({ level = 0 }) => [["fill", circle(16)], ["edge", circle(16)], ["faint", arcs(21.5, 6, 0.045)], ["lit", arcs(21.5, 6, 0.045, 0, Math.min(6, level))]],
  office: () => [["fill", "M24 13L47 24.5L24 36L1 24.5Z"], ["faint", "M1 24.5V29L24 40.5L47 29V24.5"], ["edge", "M24 13L47 24.5L24 36L1 24.5Z"]],
  runner: () => [["fill", circle(16.5)], ["edge", arcs(16.5, 4, 0.06)], ["lit", "M24 1V7.5M24 40.500V47M1 24H7.500M40.5 24H47"], ["faint", arcs(21, 4, 0.13)]],
  organization: () => [["fill", "M24 2L43 13V35L24 46L5 35V13Z"], ["edge", "M24 2L43 13V35L24 46L5 35V13Z"], ["faint", "M24 7L38.7 15.500V32.500L24 41L9.3 32.500V15.500Z"]],
  case: () => [["fill", "M6 6H42V34L34 42H6Z"], ["edge", "M6 6H42V34L34 42H6Z"], ["faint", "M42 34H34V42M2 12V2H12"], ["lit", "M6 6H20"]],
  mission: () => [["fill", "M24 5L43 24L24 43L5 24Z"], ["edge", "M24 5L43 24L24 43L5 24Z"], ["lit", "M24 0L30 6M48 24L42 30M24 48L18 42M0 24L6 18"], ["faint", "M24 11L37 24L24 37L11 24Z"]],
  place: () => [["fill", "M24 30L42 38L24 46L6 38Z"], ["faint", "M24 30L42 38L24 46L6 38Z"], ["edge", "M24 38L12 18A12.5 12.5 0 1 1 36 18Z"], ["lit", circle(0.01)]],
  item: () => [["fill", "M10 10H38V38H10Z"], ["edge", "M10 10H38V38H10Z"], ["faint", "M16 10V4M24 10V4M32 10V4M16 44V38M24 44V38M32 44V38M10 16H4M10 24H4M10 32H4M44 16H38M44 24H38M44 32H38"]],
  paper: () => [["fill", "M10 3H31L39 11V45H10Z"], ["edge", "M10 3H31L39 11V45H10Z"], ["faint", "M31 3V11H39M15 37H34M15 32H28"]],
  event: () => [["fill", "M24 9L39 24L24 39L9 24Z"], ["edge", "M24 9L39 24L24 39L9 24Z"]],
  program: () => [["fill", "M15 3H33L45 15V33L33 45H15L3 33V15Z"], ["edge", "M15 3H33L45 15V33L33 45H15L3 33V15Z"], ["faint", "M17 8H31L40 17V31L31 40H17L8 31V17Z"]],
  relay: () => [["fill", circle(15)], ["edge", circle(15)], ["faint", arcs(21, 3, 0.12)]],
  open: () => [["fill", circle(16)], ["dash", circle(19)], ["lit", "M24 17V31M17 24H31"]]
};

function shape(tagName, props) {
  const node = document.createElementNS(NS, tagName);
  for (const [name, value] of Object.entries(props)) node.setAttribute(name, value);
  return node;
}

const initialsOf = (name) => String(name ?? "").split(/[\s-]+/).filter((word) => /^\p{L}/u.test(word)).slice(0, 2).map((word) => word[0].toUpperCase()).join("");

function glyphOf(node) {
  const mark = shape("svg", { viewBox: "0 0 48 48", "aria-hidden": "true" });
  mark.append(...SHAPES[node.glyph](node).map(([part, d]) => shape("path", { d, class: `glyph-${part}` })));
  const face = node.visual?.() ?? (node.image || node.icon ? itemVisual(node) : element("b", "glyph-mono", node.mono ?? (["event", "open", "paper", "place", "relay"].includes(node.glyph) ? "" : initialsOf(node.name))));
  const holder = compose("span", "proj-glyph", mark, face);
  holder.setAttribute("aria-hidden", "true");
  return holder;
}

const lookOf = ({ glyph, tone, size, name, detail, level, mono, icon, image, picture }) => JSON.stringify([glyph, tone, size, name, detail, level, mono, icon, image, picture]);
const contentOf = (model) => JSON.stringify(model, (key, value) => key === "faded" ? undefined : typeof value === "function" ? 1 : value);
const isCut = (node) => node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1;

const storageKey = (key) => `netwatch:projection:${key}`;
function remembered(key) {
  try {
    return localStorage.getItem(storageKey(key)) === "1";
  } catch {
    return false;
  }
}

export function projectionSwitch(key, onChange) {
  let on = remembered(key);
  const node = button("Projection", () => {
    on = !on;
    try {
      localStorage.setItem(storageKey(key), on ? "1" : "");
    } catch (error) {
      console.error(error);
    }
    mark();
    onChange(on);
  }, "projection-switch");
  const mark = () => node.setAttribute("aria-pressed", String(on));
  node.dataset.icon = "projection";
  mark();
  return { el: node, get on() { return on; }, at(record) { on = !record && remembered(key); mark(); } };
}

export function projectedPage({ key, bodyEl, actionsEl, render, ...options }) {
  const view = createProjection(options);
  const control = projectionSwitch(key, render);
  actionsEl.prepend(control.el);
  bodyEl.after(view.el);
  view.el.hidden = true;
  return {
    el: control.el,
    at: control.at,
    get on() { return control.on; },
    show(modelOf) {
      const model = control.on && modelOf();
      bodyEl.hidden = Boolean(model);
      view.el.hidden = !model;
      if (model) view.draw(model);
    },
    reset: view.reset
  };
}

export function createProjection({ label, noun = ["record"], emptyText = "Nothing to project." }) {
  const [signsEl, nodesEl, moreEl] = ["proj-signs", "proj-nodes", "proj-rest"].map((name) => element("div", name));
  const emptyEl = element("p", "intro");
  const countEl = element("span", "data-label");
  const rootEl = element("div", "projection");
  const [titleEl, frameEl, gridEl, toolsEl] = [element("b", "", label), element("div", "proj-frame"), element("div", "proj-grid"), element("div", "proj-tools")];
  const drawing = createDrawing(rootEl, frameEl, TRACES);
  const fieldEl = compose("div", "proj-field", drawing.under, signsEl, nodesEl, moreEl, element("div", "proj-veil"), ...drawing.over, emptyEl);
  frameEl.append(gridEl, fieldEl);
  const stageEl = compose("div", "proj-stage", compose("div", "proj-code", titleEl, countEl, toolsEl), frameEl);
  const sideEl = element("aside", "proj-side");
  rootEl.append(stageEl, sideEl);
  const fullEl = element("dialog", "proj-full");
  const el = compose("div", "projector", rootEl, fullEl);
  const camera = createCamera(frameEl, fieldEl, gridEl, drawing.sharpen);
  let given;
  let center = null;
  let model;
  let plan;
  let shapeKey;
  let content;
  let stale = false;
  let width = 0;
  let selected = null;
  let kept = null;
  let lit = null;
  let timer;
  let open = new Map();
  let byId = new Map();
  let drawn = new Map();
  let near = new Set();
  let linked = new Map();

  sideEl.setAttribute("aria-live", "polite");
  nodesEl.setAttribute("role", "group");
  nodesEl.setAttribute("aria-label", label);
  nodesEl.setAttribute("aria-description", "Arrow keys move between records. Enter selects a record, and opens it when it is selected.");

  const linksOf = (id) => linked.get(id) ?? [];
  const buttonOf = (id) => drawn.get(id)?.control;
  const follow = (id) => {
    const open = byId.get(id)?.open;
    if (!open) return;
    fullEl.close();
    open();
  };

  function reachOf(id) {
    const reach = new Set(linksOf(id));
    if (model.layout === "tiers") for (const link of reach) for (const end of [link.from, link.beside && link.to]) for (const above of linksOf(end)) if (above.to === end && !above.beside) reach.add(above);
    return [...reach];
  }

  function spotlight(id) {
    const route = id && selected && id !== selected && routeBetween(plan.links, selected, id);
    if (route) return { links: route.links, ids: new Set(route.ids), route };
    if (id) {
      const links = reachOf(id);
      return links.length || id === selected ? { links, ids: new Set([id, ...links.flatMap(({ from, to }) => [from, to])]) } : null;
    }
    if (!kept) return null;
    const links = kept.kind ? plan.links.filter(({ kind }) => kind === kept.kind) : [];
    return { links, ids: new Set(kept.kind ? links.flatMap(({ from, to }) => [from, to]) : [...plan.at.keys()].filter((key) => byId.get(key).glyph === kept.glyph)) };
  }

  function light(id) {
    clearTimeout(timer);
    lit = id;
    const spot = spotlight(id);
    const ids = spot?.ids ?? new Set();
    for (const key of near) if (!ids.has(key)) buttonOf(key)?.removeAttribute("data-near");
    for (const key of ids) if (!near.has(key)) buttonOf(key)?.setAttribute("data-near", "");
    near = ids;
    const focus = model.focus?.id;
    const sectors = new Set((spot?.links ?? []).filter(({ from, to }) => from === focus || to === focus).map(({ from, to }) => plan.at.get(from === focus ? to : from).sector));
    drawing.light({ links: spot?.links ?? [], sectors: [...sectors], id: spot?.route ? selected : id, route: spot?.route?.links });
    const text = spot?.route ? routeText(spot.route) : counted();
    if (countEl.textContent !== text) countEl.textContent = text;
    rootEl.toggleAttribute("data-focused", Boolean(spot));
  }

  const counted = () => [plural(byId.size, ...noun), plan?.links.length && plural(plan.links.length, "connection")].filter(Boolean).join(" · ");

  function routeText({ ids, links }) {
    const unsure = links.filter(({ kind }) => kind === "suspected").length;
    const names = ids.map((id) => byId.get(id).name);
    const shown = names.length > 5 ? [...names.slice(0, 2), "…", ...names.slice(-2)] : names;
    return `${[plural(links.length, "step"), unsure && `${formatCount(unsure)} not confirmed`].filter(Boolean).join(", ")}: ${shown.join(" › ")}`;
  }

  function lightSoon(id, delay) {
    clearTimeout(timer);
    if (id !== lit) timer = setTimeout(() => plan && light(id), delay);
  }

  function keyOf() {
    const kinds = [...new Set(plan.links.map(({ kind }) => kind))];
    const glyphs = [...new Set([...plan.at.keys()].map((id) => byId.get(id).glyph))];
    const sample = (kind) => {
      const mark = shape("svg", { viewBox: "0 0 54 16", class: "proj-traces", "aria-hidden": "true" });
      const group = shape("g", { class: "trace", "data-kind": kind });
      group.append(...["trace-line", TRACES[kind].inner && "trace-inner"].filter(Boolean).map((name) => shape("path", { d: "M2 8H52", class: name })));
      if (TRACES[kind].arrow) group.append(shape("path", { d: "M-5 -5L1 0L-5 5", class: "trace-arrow", transform: "translate(34 8)" }));
      mark.append(group);
      return mark;
    };
    const line = (entry, mark, text) => {
      const [[type, value]] = Object.entries(entry);
      const control = button("", () => {
        kept = kept?.[type] === value ? null : entry;
        for (const other of sideEl.querySelectorAll(".proj-key button")) other.setAttribute("aria-pressed", String(Boolean(kept) && other === control));
        light(null);
      }, "link-button");
      control.setAttribute("aria-pressed", String(kept?.[type] === value));
      control.append(mark, element("span", "", text));
      return compose("li", "", control);
    };
    return [
      element("h4", "block-heading", "Key"),
      compose("ul", "proj-key", ...glyphs.map((glyph) => line({ glyph }, glyphOf({ glyph, mono: "", level: 4 }), model.names?.[glyph] ?? GLYPHS[glyph]))),
      ...(kinds.length ? [compose("ul", "proj-key", ...kinds.map((kind) => line({ kind }, sample(kind), model.names?.[kind] ?? TRACES[kind].label)))] : []),
      ...(model.note ? [element("p", "form-note", model.note)] : []),
      ...([...byId.values()].some((node) => node.open) ? [element("p", "form-note", "Select a record to see its details. Double-click to open it.")] : []),
      ...(plan.links.length > 1 ? [element("p", "form-note", "With a record selected, point at another to see the route between them.")] : [])
    ];
  }

  function wordOf(link, id) {
    const kind = TRACES[link.kind];
    return link.words?.[link.from === id ? 0 : 1] ?? (link.from === id ? kind.out : kind.into) ?? given.names?.[link.kind] ?? kind.label;
  }

  function recordOf(node) {
    const groups = Map.groupBy(linksOf(node.id), (link) => wordOf(link, node.id));
    const close = button("×", () => { select(null); buttonOf(node.id)?.focus({ preventScroll: true }); }, "notes-close");
    close.setAttribute("aria-label", "Close");
    const actions = [
      ...(node.open ? [[node.openLabel ?? "Open record", () => follow(node.id), "button-primary"]] : []),
      ...(linksOf(node.id).length && node.id !== model.focus?.id ? [["Center here", () => recenter(node.id)]] : []),
      ...(node.actions ?? []).map(([text, , ...rest], index) => [text, () => byId.get(node.id)?.actions[index][1](), ...rest])
    ];
    return [
      toned(compose("header", "proj-head", glyphOf({ ...node, size: "lead" }), compose("div", "", element("span", "data-label", node.code ?? model.names?.[node.glyph] ?? GLYPHS[node.glyph]), element("h3", "", node.name), node.detail && element("p", "", node.detail)), close), node.tone),
      ...(node.tags?.length ? [compose("div", "tag-list", ...node.tags.map((spec) => tag(spec)))] : []),
      ...(node.text ? [element("p", "note-text", node.text)] : []),
      ...(node.facts?.length ? [readout(node.facts)] : []),
      ...actionBar(actions),
      ...[...groups].map(([word, links]) => compose("section", "proj-links", element("h4", "block-heading", `${word} (${formatCount(links.length)})`), compose("ul", "", ...links.map((link) => {
        const other = byId.get(link.from === node.id ? link.to : link.from);
        return compose("li", "", linkButton(other.name, `Show ${other.name}`, () => select(other.id, true)), (link.note || other.detail) && element("small", "", link.note ?? other.detail));
      }))))
    ];
  }

  function rove(id) {
    const stop = drawn.has(id) ? id : drawn.keys().next().value;
    for (const [key, { control }] of drawn) control.tabIndex = key === stop ? 0 : -1;
  }

  function select(id, focus) {
    buttonOf(selected)?.setAttribute("aria-pressed", "false");
    selected = plan?.at.has(id) ? id : null;
    if (selected) kept = null;
    buttonOf(selected)?.setAttribute("aria-pressed", "true");
    rove(selected);
    light(selected);
    rootEl.toggleAttribute("data-selected", Boolean(selected));
    sideEl.replaceChildren(...(selected ? recordOf(byId.get(selected)) : keyOf()));
    if (!focus) return;
    buttonOf(selected)?.focus({ preventScroll: camera.on });
    reveal(selected);
  }

  const reveal = (id) => { if (camera.on && plan.at.has(id)) camera.reveal(plan.at.get(id)); };

  function place(node, name, { x, y, r = 0, w, wait, side, align }) {
    if (wait !== undefined) node.style.setProperty("--wait", `${Math.round(wait)}ms`);
    for (const [key, value] of Object.entries({ x, y, r, w })) if (value !== undefined) node.style.setProperty(`--${key}`, `${Math.round(value * 10) / 10}px`);
    if (side) node.dataset.side = side;
    if (align) node.dataset.align = align;
    node.classList.add(name);
    return node;
  }

  function nodeButton(node) {
    const control = toned(button("", null), node.tone);
    control.dataset.glyph = node.glyph;
    control.dataset.size = node.size ?? "node";
    control.dataset.id = node.id;
    control.setAttribute("aria-pressed", "false");
    control.append(glyphOf(node), compose("span", "proj-label", element("strong", "", node.name), node.detail && element("small", "", node.detail)));
    return control;
  }

  function headOf(head) {
    const node = compose("p", "", element("b", "", head.label), element("span", "", formatCount(head.count)));
    if (head.line) node.dataset.line = "";
    return place(node, "proj-group", head);
  }

  function bandOf(band) {
    const head = compose("p", "", element("b", "", band.label), element("span", "", formatCount(band.count)));
    if (band.icon) head.dataset.icon = band.icon;
    return place(head, "proj-band", { x: 0, y: band.y + 14, w: band.w });
  }

  function restOf({ sector, hidden, ...spot }) {
    const control = button(hidden ? `${formatCount(hidden)} more` : "Show fewer", () => {
      if (hidden) open.set(sector, (open.get(sector) ?? 0) + 1);
      else open.delete(sector);
      layout(true);
      [...moreEl.children].find((entry) => entry.dataset.sector === sector)?.focus({ preventScroll: true });
    }, "link-button");
    control.dataset.sector = sector;
    return place(control, "proj-more", spot);
  }

  function arrange(fresh, moving) {
    plan = projectionOf(model, width, open);
    linked = Map.groupBy(plan.links.flatMap((link) => link.from === link.to ? [[link.from, link]] : [[link.from, link], [link.to, link]]), ([id]) => id);
    for (const [id, pairs] of linked) linked.set(id, pairs.map(([, link]) => link));
    fieldEl.style.setProperty("--height", `${Math.ceil(plan.height)}px`);
    fieldEl.style.setProperty("--width", `${width}px`);
    const { x, y, far } = drawing.arrange({ ...plan, scope: model.layout }, width, (id) => byId.get(id).tone, { fresh: fresh && plan.at.size <= ENTRANCE, moving });
    if (fresh) for (const spot of plan.at.values()) spot.wait = Math.hypot(spot.x - x, spot.y - y) / far * WAVE;
    signsEl.replaceChildren(
      ...plan.heads.map(headOf),
      ...(plan.bands ?? []).map(bandOf),
      ...(plan.marks ?? []).map((mark) => place(element("span", "", mark.label), "proj-tick", { x: mark.x, y: 0 })),
      ...(plan.now === undefined ? [] : [place(element("span", "", "Now"), "proj-now", { x: plan.now, y: plan.height - 12 })])
    );
    moreEl.replaceChildren(...plan.more.map(restOf));
  }

  function glide(control, from, to) {
    if (!from) return control.animate([{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: getComputedStyle(control).opacity }], { duration: GLIDE });
    const [x, y] = [from.x - to.x, from.y - to.y];
    if (Math.abs(x) + Math.abs(y) > 1) control.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], { duration: GLIDE, easing: EASE });
  }

  function populate(moving) {
    const focused = nodesEl.contains(document.activeElement) && document.activeElement.dataset.id;
    const before = drawn;
    let cursor = nodesEl.firstChild;
    drawn = new Map([...plan.at].map(([id, spot]) => {
      const node = byId.get(id);
      const look = lookOf(node);
      const held = before.get(id);
      const same = held?.look === look;
      const control = same && held.spot === spot ? held.control : place(same ? held.control : nodeButton(node), "proj-node", spot);
      if (control === cursor) cursor = cursor.nextSibling;
      else nodesEl.insertBefore(control, cursor);
      return [id, { control, look, spot }];
    }));
    while (cursor) {
      const next = cursor.nextSibling;
      cursor.remove();
      cursor = next;
    }
    if (moving) for (const [id, { control, spot }] of drawn) glide(control, before.get(id)?.spot, spot);
    near = new Set([...near].filter((id) => buttonOf(id)?.hasAttribute("data-near")));
    if (focused && !nodesEl.contains(document.activeElement)) buttonOf(focused)?.focus({ preventScroll: true });
  }

  const shapeOf = () => `${width} ${JSON.stringify([...open])} ${structureOf(model)}`;
  const fade = () => { for (const [id, { control }] of drawn) control.toggleAttribute("data-faded", Boolean(byId.get(id).faded)); };

  function layout(moving) {
    if (camera.on) width = roomiest(model, { width: frameEl.clientWidth, height: frameEl.clientHeight }, open);
    const fresh = !plan;
    const key = shapeOf();
    const held = lit;
    const glides = moving && !fresh && key !== shapeKey && !isCalm() && byId.size <= GLIDERS;
    if (key !== shapeKey) arrange(fresh, glides);
    populate(glides);
    if (camera.on && key !== shapeKey) camera.fit(width, plan.height, glides);
    shapeKey = key;
    fade();
    fieldEl.toggleAttribute("data-fresh", fresh && plan.at.size <= ENTRANCE);
    select(selected);
    if (held !== selected && plan.at.has(held)) light(held);
  }

  function refresh(moving) {
    if (!stale || !width || !rootEl.checkVisibility()) return;
    stale = false;
    layout(moving);
  }

  function recenter(id) {
    center = id;
    if (id) open = new Map();
    selected = null;
    show();
    buttonOf(id)?.focus({ preventScroll: true });
  }

  function tools() {
    const named = (text, title, act) => Object.assign(button(text, act), { title, ariaLabel: title });
    const full = button("Full view", enter);
    full.dataset.icon = "fullscreen";
    toolsEl.replaceChildren(...[
      center && button("Show everything", () => recenter(null)),
      ...(camera.on
        ? [named("−", "Zoom out", () => camera.zoom(1 / STEP)), named("+", "Zoom in", () => camera.zoom(STEP)), button("Fit", () => camera.fit(width, plan.height, true)), button("Close", () => fullEl.close())]
        : [byId.size > 1 && full])
    ].filter(Boolean));
    titleEl.textContent = center ? `${label} › ${byId.get(center).name}` : label;
  }

  function enter() {
    fullEl.append(rootEl);
    fullEl.showModal();
    camera.start();
    rootEl.dataset.full = "";
    tools();
    layout(true);
  }

  function leave() {
    if (!camera.on) return;
    camera.stop();
    el.prepend(rootEl);
    delete rootEl.dataset.full;
    tools();
    width = Math.floor(fieldEl.clientWidth) || width;
    if (plan && rootEl.checkVisibility()) layout(true);
    else stale = Boolean(plan);
    toolsEl.querySelector("[data-icon]")?.focus({ preventScroll: true });
  }

  fullEl.addEventListener("close", leave);
  fullEl.setAttribute("aria-label", label);

  nodesEl.addEventListener("click", (event) => {
    const id = event.target.closest(".proj-node")?.dataset.id;
    if (!id || event.detail > 1) return;
    if (id !== selected) select(id);
    else if (event.detail) select(null);
    else follow(id);
  });
  nodesEl.addEventListener("dblclick", (event) => follow(event.target.closest(".proj-node")?.dataset.id));
  fieldEl.addEventListener("click", (event) => {
    if (!event.target.closest("button") && (selected || kept)) { kept = null; select(null); }
  });
  for (const name of ["pointerover", "focusin"]) nodesEl.addEventListener(name, (event) => {
    const node = event.target.closest(".proj-node");
    if (!node) return;
    if (node.dataset.hint === undefined && [...node.lastChild.children].some(isCut)) node.dataset.hint = [...node.lastChild.children].map((part) => part.textContent).join(" · ");
    if (name === "pointerover") return lightSoon(node.dataset.id, SETTLE.over);
    rove(node.dataset.id);
    if (!node.matches(":focus-visible")) return;
    light(node.dataset.id);
    reveal(node.dataset.id);
  });
  for (const name of ["pointerout", "focusout"]) nodesEl.addEventListener(name, (event) => { if (!event.relatedTarget?.closest?.(".proj-node")) lightSoon(selected, SETTLE.out); });
  nodesEl.addEventListener("keydown", (event) => {
    const next = neighbour(plan.at, event.target.dataset.id, event.key);
    if (!next) return;
    event.preventDefault();
    buttonOf(next).focus({ preventScroll: camera.on });
  });
  el.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !(selected || kept || center)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!selected && !kept) return recenter(null);
    const at = selected;
    kept = null;
    select(null);
    buttonOf(at)?.focus({ preventScroll: true });
  });

  const watch = new ResizeObserver(() => {
    if (camera.on) {
      if (!rootEl.checkVisibility()) fullEl.open && fullEl.isConnected ? fullEl.close() : leave();
      else if (plan) layout();
      return;
    }
    const next = Math.floor(fieldEl.clientWidth);
    if (!next) return;
    if (Math.abs(next - width) >= 2) {
      width = next;
      stale = Boolean(plan) || stale;
    }
    refresh();
  });
  for (const node of [frameEl, fieldEl]) watch.observe(node);

  function clear() {
    clearTimeout(timer);
    [plan, shapeKey, selected, kept, lit] = [undefined, undefined, null, null, null];
    [drawn, near, linked] = [new Map(), new Set(), new Map()];
    drawing.clear();
    for (const node of [signsEl, nodesEl, moreEl, sideEl]) node.replaceChildren();
    for (const name of ["data-selected", "data-focused"]) rootEl.removeAttribute(name);
    countEl.textContent = "";
  }

  function hold() {
    if (!camera.on || fullEl.matches(":modal") || !fullEl.isConnected) return;
    fullEl.removeAttribute("open");
    fullEl.showModal();
  }

  function draw(next) {
    given = next;
    if (camera.on) requestAnimationFrame(hold);
    show();
  }

  function show() {
    if (center && !nodesIn(given).some(({ id }) => id === center)) center = null;
    model = center ? centeredOn(given, center, wordOf) : given;
    const same = contentOf(model);
    byId = new Map(nodesIn(model).map((node) => [node.id, node]));
    tools();
    if (same === content && !stale && plan && shapeOf() === shapeKey) return fade();
    if (same === content && !byId.size) return;
    content = same;
    rootEl.toggleAttribute("data-empty", !byId.size);
    rootEl.dataset.layout = model.layout;
    emptyEl.textContent = byId.size ? "" : model.emptyText ?? emptyText;
    stale = Boolean(byId.size);
    if (!stale) clear();
    else if (width && rootEl.checkVisibility()) refresh(true);
    else requestAnimationFrame(() => refresh());
  }

  function reset() {
    fullEl.close();
    clear();
    [given, model, center, content, stale, open, byId] = [undefined, undefined, null, undefined, false, new Map(), new Map()];
  }

  return { el, draw, reset };
}
