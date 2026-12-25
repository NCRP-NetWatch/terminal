import { tipOf } from "../rules/projection.js";
import { canvasLayer, draw, inkReader, lengthOf, motion } from "./engine.js";

const REACH = 12;
const SIGNALS = 40;
const RUN = 760;
const LEAD = 260;
const REST = 4200;
const GROW = 520;
const PASSES = [[46, 1.5, 0.35], [24, 2, 0.6], [7, 2.5, 1]];
const BROKEN = new Set(["suspected", "former", "hostile", "strained"]);

const circleAt = (x, y, r) => {
  const path = new Path2D();
  path.arc(x, y, r, 0, 2 * Math.PI);
  return path;
};

const spanOf = (d) => {
  const numbers = d.match(/-?\d+(?:\.\d+)?/g).map(Number);
  let [top, bottom] = [Infinity, -Infinity];
  for (let index = 1; index < numbers.length; index += 2) [top, bottom] = [Math.min(top, numbers[index]), Math.max(bottom, numbers[index])];
  return { top: top - REACH, bottom: bottom + REACH };
};

const axonOf = ({ start, end }) => {
  const mid = (start.x + end.x) / 2;
  const edge = (from, to) => `${mid} ${start.y + from} ${mid} ${end.y + to} ${end.x} ${end.y + to}`;
  const strand = (from, bend) => `M${start.x} ${start.y + from}C${mid - bend} ${start.y + from * 2.2} ${mid + bend} ${end.y - from * 1.6} ${end.x} ${end.y}`;
  return {
    body: `M${start.x} ${start.y - 9}C${edge(-9, -1.5)}L${end.x} ${end.y + 1.5}C${mid} ${end.y + 1.5} ${mid} ${start.y + 9} ${start.x} ${start.y + 9}Z`,
    strands: [strand(-11, 18), strand(12, 30), strand(5, -24)],
    core: `M${start.x + Math.sign(end.x - start.x) * 26} ${start.y}C${edge(0, 0)}`,
    end
  };
};

export function createDrawing(rootEl, kinds) {
  const inks = inkReader(rootEl, "proj-traces");
  const ink = inks.of;
  const under = canvasLayer("proj-layer", (ctx, top, bottom) => {
    ctx.save();
    if (front < 1) {
      ctx.beginPath();
      ctx.arc(source.x, source.y, front * source.far, 0, 2 * Math.PI);
      ctx.clip();
    }
    paint(ctx, ground, top, bottom);
    ctx.restore();
  });
  const over = canvasLayer("proj-layer proj-lights", (ctx, top, bottom) => {
    paint(ctx, lit, top, bottom);
    for (const sent of signals) if (sent.mark.top < bottom && sent.mark.bottom > top) run(ctx, sent);
  }, () => { if (!signals.length) rest(); });
  const flow = motion(step);
  const growth = motion((time) => {
    front = Math.min(1, time / GROW);
    under.paint();
    return front < 1;
  });
  let plan;
  let ground = [];
  let lit = [];
  let signals = [];
  let marks = new Map();
  let axons = new Map();
  let waiting = 0;
  let now = 0;
  let front = 1;
  let source;
  let signal;

  function paint(ctx, list, top, bottom) {
    for (const mark of list) if (mark.top < bottom && mark.bottom > top) for (const [path, look] of mark.parts) draw(ctx, path, look);
  }

  const lookOf = (link, part, on) => ink([on ? "traces traces-lit" : "traces"], ["trace", { kind: link.kind, tone: link.tone, quiet: link.quiet ? "" : undefined }], [part]);

  function markOf(link, d) {
    const kind = kinds[link.kind];
    const path = new Path2D(d);
    const tip = kind.arrow && new Path2D();
    if (tip) {
      const { x, y, turn } = tipOf(d);
      tip.addPath(new Path2D("M-5 -5L1 0L-5 5"), new DOMMatrix().translate(x, y).rotate(turn));
    }
    const partsOf = (on) => [[path, "trace-case"], [path, "trace-line"], kind.inner && [path, "trace-inner"], tip && [tip, "trace-arrow"]].filter(Boolean).map(([shape, name]) => [shape, lookOf(link, name, on)]);
    return { d, path, parts: partsOf(false), bright: partsOf(true), ...spanOf(d) };
  }

  function axonMark(axon) {
    const { body, strands, core, end } = axonOf(axon);
    const parts = [new Path2D(body), ...strands.map((d) => new Path2D(d)), circleAt(end.x, end.y, 4.5)];
    const partsOf = (on) => parts.map((path, index) => [path, ink([on ? "traces traces-lit" : "traces"], [index === 0 ? "axon" : index < parts.length - 1 ? "axon-strand" : "axon-joint"])]);
    return { d: core, path: new Path2D(core), parts: partsOf(false), bright: partsOf(true), ...spanOf(body) };
  }

  function guides(width, toneOf) {
    const line = (d, name, tone) => ({ parts: [[new Path2D(d), ink(["traces"], [name, { tone }])]], ...spanOf(d) });
    const { bands = [], marks: ticks = [], now: today, orbit, ports = [], at, height } = plan;
    return [
      ...bands.slice(0, -1).map((band) => line(`M0 ${band.y + band.height}L${width} ${band.y + band.height}`, "guide")),
      ...ticks.map(({ x }) => line(`M${x} 26L${x} ${height - 10}`, "guide guide-tick")),
      ...(today === undefined ? [] : [line(`M${today} 26L${today} ${height - 10}`, "guide guide-now")]),
      ...(orbit ? [1, 0.62, 0.3].map((scale) => {
        const path = new Path2D();
        path.ellipse(orbit.cx, orbit.cy, orbit.rx * scale, orbit.ry * scale, 0, 0, 2 * Math.PI);
        return { parts: [[path, ink(["traces"], ["guide"])]], top: orbit.cy - orbit.ry, bottom: orbit.cy + orbit.ry };
      }) : []),
      ...[...at].filter(([, spot]) => spot.until).map(([id, { x, y, r, until }]) => line(`M${x + r + 2} ${y + r - 3}L${until} ${y + r - 3}M${until} ${y + r - 8}L${until} ${y + r + 2}`, "span", toneOf(id))),
      ...[...new Set(ports)].map((id) => at.get(id)).map(({ x, y, r, w }) => ({ parts: [[circleAt(x + r + w + 12, y, 2.5), ink(["traces"], ["port"])]], top: y - 3, bottom: y + 3 }))
    ];
  }

  function run(ctx, { mark, delay, back, faint }) {
    const time = (now - delay) / RUN;
    if (time <= 0 || time >= 1) return;
    mark.length ??= lengthOf(mark.d);
    const head = (1 - (1 - time) ** 2) * (mark.length + PASSES[0][0]);
    for (const [tail, width, alpha] of PASSES) {
      ctx.lineDashOffset = back ? head - mark.length : tail - head;
      draw(ctx, mark.path, { stroke: signal.stroke, width, alpha: alpha * signal.alpha * (faint ? 0.55 : 1), dash: [tail, 2 * mark.length + 4 * tail] });
    }
    ctx.lineDashOffset = 0;
  }

  function step(time) {
    now = time;
    if (!over.shown) {
      signals = [];
      return false;
    }
    const [top, bottom] = [Math.min(...signals.map(({ mark }) => mark.top)), Math.max(...signals.map(({ mark }) => mark.bottom))];
    const moving = time < Math.max(...signals.map(({ delay }) => delay)) + RUN;
    if (!moving) signals = [];
    over.paint(top, bottom);
    if (!moving) rest();
    return moving;
  }

  function send(id, links, faint) {
    flow.stop();
    now = 0;
    const hub = id === plan.focus;
    const paths = hub ? links.map((link) => plan.at.get(link.from === id ? link.to : link.from).sector) : links.filter(({ from, to }) => from === plan.focus || to === plan.focus).map(() => plan.at.get(id).sector);
    signals = links.length > SIGNALS ? [] : [
      ...[...new Set(paths)].map((sector) => axons.get(sector)).filter(Boolean).map((mark) => ({ mark, delay: hub ? 0 : LEAD * 1.5, back: !hub, faint })),
      ...links.map((link) => ({ mark: marks.get(link), delay: hub && axons.size ? LEAD : 0, back: link.from !== id, faint }))
    ];
    if (signals.length) flow.start();
  }

  function rest() {
    clearTimeout(waiting);
    if (lit.length || !plan || !flow.allowed) return;
    waiting = setTimeout(() => {
      if (!over.shown) return;
      if (document.hidden) return rest();
      const firm = plan.links.filter(({ kind }) => !BROKEN.has(kind));
      const hub = plan.focus ?? firm[Math.floor(Math.random() * firm.length)]?.from;
      if (hub) send(hub, firm.filter(({ from, to }) => from === hub || to === hub), true);
    }, REST);
  }

  return {
    under: under.el,
    over: over.el,
    arrange(next, width, toneOf, fresh) {
      this.clear();
      plan = next;
      inks.scope(plan.scope);
      signal = ink(["trace-signal"]);
      const { x, y } = plan.at.get(plan.focus) ?? (plan.orbit ? { x: plan.orbit.cx, y: plan.orbit.cy } : { x: width / 2, y: 0 });
      source = { x, y, far: Math.hypot(Math.max(x, width - x), Math.max(y, plan.height - y)) };
      front = fresh && growth.allowed ? 0 : 1;
      marks = new Map(plan.links.map((link, index) => [link, markOf(link, plan.paths[index])]));
      axons = new Map(plan.axons.map((axon) => [axon.sector, axonMark(axon)]));
      ground = [...axons.values(), ...guides(width, toneOf), ...marks.values()];
      inks.read();
      for (const layer of [under, over]) layer.size(width, Math.ceil(plan.height));
      under.paint();
      over.paint();
      if (front < 1) growth.start();
      rest();
      return source;
    },
    light(links, sectors, id) {
      clearTimeout(waiting);
      flow.stop();
      signals = [];
      lit = [...sectors.map((sector) => axons.get(sector)).filter(Boolean), ...links.map((link) => marks.get(link))].map(({ bright, top, bottom }) => ({ parts: bright, top, bottom }));
      over.paint();
      if (id && flow.allowed) send(id, links);
      else rest();
    },
    clear() {
      clearTimeout(waiting);
      flow.stop();
      growth.stop();
      [plan, ground, lit, signals, marks, axons] = [undefined, [], [], [], new Map(), new Map()];
      over.paint();
    }
  };
}
