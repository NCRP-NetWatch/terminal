import { actionBar, button, compose, element, itemVisual, linkButton, readout, tag, toned } from "./dom.js";
import { formatCount, plural } from "../rules/format.js";
import { nodesIn, projectionOf } from "../rules/projection.js";

const NS = "http://www.w3.org/2000/svg";
const SIGNAL = 7;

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
  if (node.image || node.visual) holder.dataset.pictured = "";
  holder.setAttribute("aria-hidden", "true");
  return holder;
}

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
  const under = shape("g", { class: "traces" });
  const over = shape("g", { class: "traces traces-lit" });
  const drawing = shape("svg", { class: "proj-traces", "aria-hidden": "true" });
  drawing.append(under, over);
  const fieldEl = element("div", "proj-field");
  const countEl = element("span", "data-label");
  const stageEl = compose("div", "proj-stage", compose("p", "proj-code", element("b", "", label), countEl), fieldEl);
  const sideEl = element("aside", "proj-side");
  const rootEl = compose("div", "projection", stageEl, sideEl);
  const el = compose("div", "projector", rootEl);
  let model;
  let plan;
  let width = 0;
  let selected = null;
  let open = new Map();
  let byId = new Map();
  let buttons = new Map();
  let traces = [];

  sideEl.setAttribute("aria-live", "polite");
  fieldEl.setAttribute("role", "group");
  fieldEl.setAttribute("aria-label", label);

  const linksOf = (id) => plan.links.filter(({ from, to }) => from === id || to === id);

  function traceOf(link) {
    const kind = TRACES[link.kind];
    const d = plan.path(link);
    const parts = [shape("path", { d, class: "trace-case" }), shape("path", { d, class: "trace-line" }), kind.inner && shape("path", { d, class: "trace-inner" })].filter(Boolean);
    if (kind.arrow) {
      const reach = parts[1].getTotalLength();
      const [tip, back] = [reach - 9, reach - 10].map((at) => parts[1].getPointAtLength(Math.max(0, at)));
      const turn = Math.atan2(tip.y - back.y, tip.x - back.x) * 180 / Math.PI;
      parts.push(shape("path", { d: "M-5 -5L1 0L-5 5", class: "trace-arrow", transform: `translate(${tip.x.toFixed(1)} ${tip.y.toFixed(1)}) rotate(${turn.toFixed(1)})` }));
    }
    const group = shape("g", { class: "trace", "data-kind": link.kind });
    if (link.tone) group.dataset.tone = link.tone;
    if (link.quiet) group.dataset.quiet = "";
    group.append(...parts);
    return { link, group };
  }

  function reachOf(id) {
    const reach = new Set(linksOf(id));
    if (model.layout === "tiers") for (const link of reach) for (const above of plan.links) if (!above.beside && [link.from, link.beside && link.to].includes(above.to)) reach.add(above);
    return reach;
  }

  function light(id) {
    const reach = id && reachOf(id);
    const lit = id ? traces.filter(({ link }) => reach.has(link)) : [];
    const near = new Set(lit.flatMap(({ link }) => [link.from, link.to]));
    if (id) near.add(id);
    const quiet = !id || near.size < 2 && id !== selected;
    rootEl.toggleAttribute("data-focused", !quiet);
    for (const [key, node] of buttons) node.toggleAttribute("data-near", near.has(key));
    over.replaceChildren(...(quiet ? [] : lit).map(({ link, group }) => {
      const copy = group.cloneNode(true);
      const line = copy.querySelector(".trace-line");
      const signal = shape("path", { d: line.getAttribute("d"), class: "trace-signal", pathLength: 100, "stroke-dasharray": `${SIGNAL} 200` });
      if (link.to === id && link.from !== id) signal.dataset.back = "";
      copy.append(signal);
      return copy;
    }));
  }

  function keyOf() {
    const kinds = [...new Set(plan.links.map(({ kind }) => kind))];
    const glyphs = [...new Map([...plan.at.keys()].map((id) => byId.get(id)).map((node) => [node.glyph, node])).values()];
    const sample = (kind) => {
      const mark = shape("svg", { viewBox: "0 0 54 16", class: "proj-traces", "aria-hidden": "true" });
      const group = shape("g", { class: "trace", "data-kind": kind });
      group.append(...["trace-line", TRACES[kind].inner && "trace-inner"].filter(Boolean).map((name) => shape("path", { d: "M2 8H52", class: name })));
      if (TRACES[kind].arrow) group.append(shape("path", { d: "M-5 -5L1 0L-5 5", class: "trace-arrow", transform: "translate(34 8)" }));
      mark.append(group);
      return mark;
    };
    const line = (mark, text) => compose("li", "", mark, element("span", "", text));
    return [
      element("h4", "block-heading", "Key"),
      compose("ul", "proj-key", ...glyphs.map(({ glyph }) => line(glyphOf({ glyph, mono: "", level: 4 }), model.names?.[glyph] ?? GLYPHS[glyph]))),
      ...(kinds.length ? [compose("ul", "proj-key", ...kinds.map((kind) => line(sample(kind), model.names?.[kind] ?? TRACES[kind].label)))] : []),
      ...(model.note ? [element("p", "form-note", model.note)] : [])
    ];
  }

  function wordOf(link, id) {
    const kind = TRACES[link.kind];
    return link.words?.[link.from === id ? 0 : 1] ?? (link.from === id ? kind.out : kind.into) ?? model.names?.[link.kind] ?? kind.label;
  }

  function recordOf(node) {
    const groups = Map.groupBy(linksOf(node.id), (link) => wordOf(link, node.id));
    const actions = [...(node.open ? [[node.openLabel ?? "Open record", node.open, "button-primary"]] : []), ...(node.actions ?? [])];
    return [
      toned(compose("header", "proj-head", glyphOf({ ...node, size: "lead" }), compose("div", "", element("span", "data-label", node.code ?? model.names?.[node.glyph] ?? GLYPHS[node.glyph]), element("h3", "", node.name), node.detail && element("p", "", node.detail))), node.tone),
      ...(node.tags?.length ? [compose("div", "tag-list", ...node.tags.map((spec) => tag(spec)))] : []),
      ...(node.text ? [element("p", "note-text", node.text)] : []),
      ...(node.facts?.length ? [readout(node.facts)] : []),
      ...actionBar(actions),
      ...[...groups].flatMap(([word, links]) => {
        const others = links.map((link) => ({ link, other: byId.get(link.from === node.id ? link.to : link.from) }));
        return [compose("section", "proj-links", element("h4", "block-heading", `${word} (${formatCount(others.length)})`), compose("ul", "", ...others.map(({ link, other }) => compose("li", "", linkButton(other.name, `Show ${other.name}`, () => select(other.id, true)), (link.note || other.detail) && element("small", "", link.note ?? other.detail)))))];
      }),
      button("Back to key", () => select(null), "link-button proj-clear")
    ];
  }

  function select(id, focus) {
    selected = plan?.at.has(id) ? id : null;
    for (const [key, node] of buttons) node.setAttribute("aria-pressed", String(key === selected));
    light(selected);
    rootEl.toggleAttribute("data-selected", Boolean(selected));
    sideEl.replaceChildren(...(selected ? recordOf(byId.get(selected)) : keyOf()));
    if (focus) buttons.get(selected)?.focus({ preventScroll: false });
  }

  function place(node, name, { x, y, r = 0, w, side, align }) {
    for (const [key, value] of Object.entries({ x, y, r, w })) if (value !== undefined) node.style.setProperty(`--${key}`, `${Math.round(value * 10) / 10}px`);
    if (side) node.dataset.side = side;
    if (align) node.dataset.align = align;
    node.classList.add(name);
    return node;
  }

  function nodeButton(node, spot) {
    const control = toned(button("", null), node.tone);
    control.dataset.glyph = node.glyph;
    control.dataset.size = node.size ?? "node";
    control.dataset.id = node.id;
    if (node.faded) control.dataset.faded = "";
    control.append(glyphOf(node), compose("span", "proj-label", element("strong", "", node.name), node.detail && element("small", "", node.detail)));
    return place(control, "proj-node", spot);
  }

  function headOf(head) {
    const node = compose("p", "", element("b", "", head.label), element("span", "", formatCount(head.count)));
    if (head.line) node.dataset.line = "";
    return place(node, "proj-group", head);
  }

  function axon({ start, end }) {
    const mid = (start.x + end.x) / 2;
    const edge = (lift, far) => `${mid} ${start.y + lift} ${mid} ${end.y + far} ${end.x} ${end.y + far}`;
    const d = `M${start.x} ${start.y - 9}C${edge(-9, -1.5)}L${end.x} ${end.y + 1.5}C${mid} ${end.y + 1.5} ${mid} ${start.y + 9} ${start.x} ${start.y + 9}Z`;
    return [shape("path", { d, class: "axon" }), shape("circle", { cx: end.x, cy: end.y, r: 4.5, class: "axon-joint" })];
  }

  function groundOf() {
    const line = (x1, y1, x2, y2, name) => shape("path", { d: `M${x1} ${y1}L${x2} ${y2}`, class: name });
    return [
      ...plan.axons.flatMap(axon),
      ...(plan.bands ?? []).flatMap(({ y, height }) => [line(0, y + height, width, y + height, "guide")]),
      ...(plan.marks ?? []).map(({ x }) => line(x, 26, x, plan.height - 10, "guide guide-tick")),
      ...(plan.now === undefined ? [] : [line(plan.now, 26, plan.now, plan.height - 10, "guide guide-now")]),
      ...(plan.orbit ? [1, 0.62, 0.3].map((scale) => shape("ellipse", { cx: plan.orbit.cx, cy: plan.orbit.cy, rx: plan.orbit.rx * scale, ry: plan.orbit.ry * scale, class: "guide" })) : []),
      ...[...plan.at].filter(([, spot]) => spot.until).map(([id, { x, y, r, until }]) => toned(shape("path", { d: `M${x + r + 2} ${y + r - 3}H${until}M${until} ${y + r - 8}V${y + r + 2}`, class: "span" }), byId.get(id).tone)),
      ...[...new Set(plan.ports)].map((id) => plan.at.get(id)).map(({ x, y, r, w }) => shape("circle", { cx: x + r + w + 12, cy: y, r: 2.5, class: "port" }))
    ];
  }

  function layout(fresh) {
    if (!model || !width) return;
    plan = projectionOf(model, width, open);
    countEl.textContent = [plural(byId.size, ...noun), plan.links.length && plural(plan.links.length, "connection")].filter(Boolean).join(" · ");
    fieldEl.style.setProperty("--height", `${Math.ceil(plan.height)}px`);
    drawing.setAttribute("viewBox", `0 0 ${width} ${Math.ceil(plan.height)}`);
    buttons = new Map([...plan.at].map(([id, spot]) => [id, nodeButton(byId.get(id), spot)]));
    fieldEl.replaceChildren(drawing,
      ...plan.heads.map(headOf),
      ...(plan.bands ?? []).map((band) => {
        const head = compose("p", "", element("b", "", band.label), element("span", "", formatCount(band.count)));
        if (band.icon) head.dataset.icon = band.icon;
        return place(head, "proj-band", { x: 0, y: band.y + 14, w: band.w });
      }),
      ...(plan.marks ?? []).map((mark) => place(element("span", "", mark.label), "proj-tick", { x: mark.x, y: 0 })),
      ...(plan.now === undefined ? [] : [place(element("span", "", "Now"), "proj-now", { x: plan.now, y: plan.height - 12 })]),
      ...buttons.values(),
      ...plan.more.map((entry) => place(button(`${formatCount(entry.hidden)} more`, () => { open.set(entry.sector, (open.get(entry.sector) ?? 0) + 1); layout(); }, "link-button"), "proj-more", entry)));
    traces = plan.links.map(traceOf);
    under.replaceChildren(...groundOf(), ...traces.map(({ group }) => group));
    fieldEl.toggleAttribute("data-fresh", Boolean(fresh));
    select(selected);
  }

  fieldEl.addEventListener("click", (event) => {
    const node = event.target.closest(".proj-node");
    if (node) select(node.dataset.id === selected ? null : node.dataset.id);
    else if (!event.target.closest("button")) select(null);
  });
  fieldEl.addEventListener("dblclick", (event) => byId.get(event.target.closest(".proj-node")?.dataset.id)?.open?.());
  for (const name of ["pointerover", "focusin"]) fieldEl.addEventListener(name, (event) => {
    const node = event.target.closest(".proj-node");
    if (node && (name === "pointerover" || node.matches(":focus-visible"))) light(node.dataset.id);
  });
  for (const name of ["pointerout", "focusout"]) fieldEl.addEventListener(name, (event) => { if (event.target.closest(".proj-node") && !event.relatedTarget?.closest?.(".proj-node")) light(selected); });
  el.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !selected) return;
    event.preventDefault();
    event.stopPropagation();
    const at = selected;
    select(null);
    buttons.get(at)?.focus({ preventScroll: true });
  });

  new ResizeObserver(([{ contentRect }]) => {
    const next = Math.floor(contentRect.width);
    if (!next || Math.abs(next - width) < 2) return;
    const first = !width;
    width = next;
    layout(first);
  }).observe(fieldEl);

  function draw(next) {
    const fresh = !model;
    model = next;
    byId = new Map(nodesIn(model).map((node) => [node.id, node]));
    const empty = !byId.size;
    rootEl.toggleAttribute("data-empty", empty);
    rootEl.dataset.layout = model.layout;
    countEl.textContent = "";
    if (empty) {
      fieldEl.replaceChildren(element("p", "intro", model.emptyText ?? emptyText));
      sideEl.replaceChildren();
      return;
    }
    layout(fresh);
  }

  return { el, draw, reset() { model = undefined; selected = null; open = new Map(); fieldEl.replaceChildren(); sideEl.replaceChildren(); } };
}
