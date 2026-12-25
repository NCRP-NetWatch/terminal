import { tipOf } from "../rules/projection.js";
import { between, boxOf, canvasLayer, draw, easeOut, inkReader, isCalm, meets, motion, resampled, reversed, traceOf } from "./engine.js";
import { lengthOf, signalLayer } from "./signals.js";

export const GLIDE = 460;
const REACH = 12;
const CROWD = 420;
const PACE = 0.85;
const RUN = { least: 200, most: 620 };
const HOPS = 3;
const FADES = [1, 0.5, 0.26];
const REST = 5200;
const SOON = 760;
const GROW = 520;
const SAMPLES = 28;
const BROKEN = new Set(["suspected", "former", "hostile", "strained"]);

const circleAt = (x, y, r) => {
  const path = new Path2D();
  path.arc(x, y, r, 0, 2 * Math.PI);
  return path;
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

const facing = (spot, far, trace) => {
  const gap = ({ x, y }, index) => Math.hypot(trace.at(index) - x, trace.at(index + 1) - y);
  return gap(spot, 0) + gap(far, -2) <= gap(far, 0) + gap(spot, -2) ? trace : reversed(trace);
};

export function createDrawing(rootEl, frameEl, kinds) {
  const inks = inkReader(rootEl, "proj-traces");
  const ink = inks.of;
  const under = canvasLayer("proj-layer", (ctx, box) => {
    if (share < 1) return glide(ctx, box);
    ctx.save();
    if (front < 1) {
      ctx.beginPath();
      ctx.arc(source.x, source.y, front * source.far, 0, 2 * Math.PI);
      ctx.clip();
    }
    paint(ctx, ground, box);
    ctx.restore();
  });
  const over = canvasLayer("proj-layer proj-lights", (ctx, box) => { if (share === 1) paint(ctx, lit, box); }, () => { if (!signals.running) rest(); });
  const signals = signalLayer("proj-layer proj-lights", frameEl, () => rest());
  const growth = motion((time) => {
    front = Math.min(1, time / GROW);
    under.paint();
    return front < 1;
  });
  const gliding = motion((time) => {
    share = Math.min(1, time / GLIDE);
    under.paint();
    if (share < 1) return true;
    before = undefined;
    over.paint();
    fire();
    return false;
  });
  let plan;
  let ground = [];
  let lit = [];
  let marks = new Map();
  let axons = new Map();
  let near = new Map();
  let before;
  let waiting = 0;
  let front = 1;
  let share = 1;
  let source;
  let signal;
  let sent;
  let early = false;
  let next = 0;

  function paint(ctx, list, box, strength) {
    for (const mark of list) if (meets(mark.box, box)) for (const [path, look] of mark.parts) draw(ctx, path, look, strength);
  }

  function glide(ctx, box) {
    const moved = easeOut(share);
    const leaving = Math.max(0, 1 - share * 2.5);
    if (leaving) paint(ctx, before.gone, box, leaving);
    paint(ctx, before.fresh, box, moved);
    for (const { from, to, parts, span } of before.pairs) {
      if (!meets(span, box)) continue;
      const path = between(from, to, moved);
      for (const [, look] of parts) draw(ctx, path, look);
    }
  }

  const lookOf = (link, part, on) => ink([on ? "traces traces-lit" : "traces"], ["trace", { kind: link.kind, tone: link.tone, quiet: link.quiet ? "" : undefined }], [part]);

  function markOf(link, d) {
    const kind = kinds[link.kind];
    const path = new Path2D(d);
    const trace = traceOf(d);
    const tip = kind.arrow && new Path2D();
    if (tip) {
      const { x, y, turn } = tipOf(d);
      tip.addPath(new Path2D("M-5 -5L1 0L-5 5"), new DOMMatrix().translate(x, y).rotate(turn));
    }
    const partsOf = (on) => [[path, "trace-case"], [path, "trace-line"], kind.inner && [path, "trace-inner"], tip && [tip, "trace-arrow"]].filter(Boolean).map(([shape, name]) => [shape, lookOf(link, name, on)]);
    const parts = partsOf(false);
    return { trace, parts, lines: parts.slice(0, tip ? -1 : undefined), bright: partsOf(true), box: boxOf(trace, REACH) };
  }

  function axonMark(axon) {
    const { body, strands, core, end } = axonOf(axon);
    const parts = [new Path2D(body), ...strands.map((d) => new Path2D(d)), circleAt(end.x, end.y, 4.5)];
    const partsOf = (on) => parts.map((path, index) => [path, ink([on ? "traces traces-lit" : "traces"], [index === 0 ? "axon" : index < parts.length - 1 ? "axon-strand" : "axon-joint"])]);
    return { trace: traceOf(core), parts: partsOf(false), bright: partsOf(true), box: boxOf(traceOf(body.slice(0, -1)), REACH * 2) };
  }

  function guides(width, toneOf) {
    const line = (d, name, tone) => ({ parts: [[new Path2D(d), ink(["traces"], [name, { tone }])]], box: boxOf(traceOf(d), REACH) });
    const { bands = [], marks: ticks = [], now: today, orbit, ports = [], at, height } = plan;
    return [
      ...bands.slice(0, -1).map((band) => line(`M0 ${band.y + band.height}L${width} ${band.y + band.height}`, "guide")),
      ...ticks.map(({ x }) => line(`M${x} 26L${x} ${height - 10}`, "guide guide-tick")),
      ...(today === undefined ? [] : [line(`M${today} 26L${today} ${height - 10}`, "guide guide-now")]),
      ...(orbit ? [1, 0.62, 0.3].map((scale) => {
        const path = new Path2D();
        path.ellipse(orbit.cx, orbit.cy, orbit.rx * scale, orbit.ry * scale, 0, 0, 2 * Math.PI);
        return { parts: [[path, ink(["traces"], ["guide"])]], box: boxOf([orbit.cx - orbit.rx, orbit.cy - orbit.ry, orbit.cx + orbit.rx, orbit.cy + orbit.ry]) };
      }) : []),
      ...[...at].filter(([, spot]) => spot.until).map(([id, { x, y, r, until }]) => line(`M${x + r + 2} ${y + r - 3}L${until} ${y + r - 3}M${until} ${y + r - 8}L${until} ${y + r + 2}`, "span", toneOf(id))),
      ...[...new Set(ports)].map((id) => at.get(id)).map(({ x, y, r, w }) => ({ parts: [[circleAt(x + r + w + 12, y, 2.5), ink(["traces"], ["port"])]], box: boxOf([x + r + w + 12, y], 3) }))
    ];
  }

  function wireOf(link, id) {
    const { trace } = marks.get(link);
    const other = link.from === id ? link.to : link.from;
    const outer = [link.from, link.to].includes(plan.focus) && axons.get(plan.at.get(link.from === plan.focus ? link.to : link.from).sector);
    const [spot, far] = [plan.at.get(id), plan.at.get(other)];
    const onward = facing(spot, far, trace);
    if (!outer) return onward;
    return id === plan.focus ? [...outer.trace, ...onward] : [...onward, ...reversed(outer.trace)];
  }

  function cascade(id, among, hops, strength) {
    const runs = [];
    const ripples = [];
    const reached = new Map([[id, 0]]);
    const used = new Set();
    let edge = [id];
    for (let hop = 0; hop < hops && edge.length; hop += 1) {
      const next = [];
      for (const at of edge) for (const link of near.get(at) ?? []) {
        if (used.has(link) || BROKEN.has(link.kind) || among && !among.has(link)) continue;
        const other = link.from === at ? link.to : link.from;
        used.add(link);
        if (reached.has(other) && !among) continue;
        const points = wireOf(link, at);
        const length = lengthOf(points);
        const time = Math.min(RUN.most, Math.max(RUN.least, length / PACE));
        const delay = reached.get(at);
        const power = strength * (among ? 1 : FADES[hop]);
        runs.push({ points, color: lookOf(link, "trace-line", true).stroke || signal.stroke, strength: power, delay, speed: length / time });
        if (reached.has(other)) continue;
        reached.set(other, delay + time);
        next.push(other);
        const { x, y, r } = plan.at.get(other);
        if (among || hop < 2) ripples.push({ x, y, r, color: signal.stroke, strength: power * 0.8, delay: delay + time });
      }
      edge = next;
      if (runs.length > CROWD) return { runs: runs.slice(0, CROWD), ripples: [] };
    }
    return { runs, ripples };
  }

  function fire() {
    cancelAnimationFrame(next);
    if (sent) next = requestAnimationFrame(() => setTimeout(send));
    else rest();
  }

  function send() {
    if (share < 1) return;
    if (!sent || !plan?.at.has(sent.id) || !signals.able) return rest();
    const { runs, ripples } = cascade(sent.id, sent.route && new Set(sent.route), sent.route ? sent.route.length : HOPS, 1);
    if (!signals.send(runs, ripples)) rest();
  }

  function rest() {
    clearTimeout(waiting);
    if (lit.length || !plan || isCalm()) return;
    waiting = setTimeout(() => {
      if (!over.shown || lit.length) return;
      if (document.hidden) return rest();
      const firm = plan.links.filter(({ kind }) => !BROKEN.has(kind));
      const hub = plan.focus ?? firm[Math.floor(Math.random() * firm.length)]?.from;
      if (!hub || !signals.able) return;
      const { runs, ripples } = cascade(hub, null, HOPS, early ? 0.9 : 0.5);
      early = false;
      signals.send(runs, ripples);
    }, early ? SOON : REST);
  }

  const keyOf = ({ from, to, kind }) => [...[from, to].sort(), kind].join("\n");

  function glideFrom(old, lines) {
    const known = new Map(old.plan.links.map((link) => [keyOf(link), old.marks.get(link)]));
    const kept = new Set();
    const pairs = [];
    const fresh = [...axons.values(), ...lines];
    for (const link of plan.links) {
      const [mark, past] = [marks.get(link), known.get(keyOf(link))];
      if (!past) {
        fresh.push(mark);
        continue;
      }
      kept.add(past);
      const [from, to] = [[old.plan, past], [plan, mark]].map(([{ at }, { trace }]) => resampled(facing(at.get(link.from), at.get(link.to), trace), SAMPLES));
      pairs.push({ from, to, parts: mark.lines, span: boxOf([...from, ...to], REACH) });
    }
    return { pairs, fresh, gone: [...old.past, ...[...old.marks.values()].filter((mark) => !kept.has(mark))] };
  }

  return {
    under: under.el,
    over: [over.el, signals.el],
    arrange(next, width, toneOf, { fresh, moving }) {
      const old = moving && !isCalm() && plan && { plan, marks, past: ground.slice(0, ground.length - marks.size) };
      this.clear();
      plan = next;
      near = Map.groupBy(plan.links.flatMap((link) => [[link.from, link], [link.to, link]]), ([id]) => id);
      for (const [id, pairs] of near) near.set(id, [...new Set(pairs.map(([, link]) => link))]);
      inks.scope(plan.scope);
      signal = ink(["trace-signal"]);
      const { x, y } = plan.at.get(plan.focus) ?? (plan.orbit ? { x: plan.orbit.cx, y: plan.orbit.cy } : { x: width / 2, y: 0 });
      source = { x, y, far: Math.hypot(Math.max(x, width - x), Math.max(y, plan.height - y)) };
      front = fresh && !isCalm() ? 0 : 1;
      marks = new Map(plan.links.map((link, index) => [link, markOf(link, plan.paths[index])]));
      axons = new Map(plan.axons.map((axon) => [axon.sector, axonMark(axon)]));
      const lines = guides(width, toneOf);
      ground = [...axons.values(), ...lines, ...marks.values()];
      inks.read();
      if (old) {
        before = glideFrom(old, lines);
        share = 0;
      }
      for (const layer of [under, over]) layer.size(width, Math.ceil(plan.height));
      under.paint();
      over.paint();
      early = front < 1 || share < 1;
      if (front < 1) growth.start();
      if (share < 1) gliding.start();
      rest();
      return source;
    },
    light({ links, sectors, id, route }) {
      clearTimeout(waiting);
      signals.stop();
      lit = [...sectors.map((sector) => axons.get(sector)).filter(Boolean), ...links.map((link) => marks.get(link))].map(({ bright, box }) => ({ parts: bright, box }));
      sent = id && { id, route };
      if (share < 1) return;
      over.paint();
      fire();
    },
    sharpen(scale) { for (const layer of [under, over]) layer.sharpen(scale); },
    clear() {
      clearTimeout(waiting);
      signals.stop();
      for (const moving of [growth, gliding]) moving.stop();
      [plan, ground, lit, marks, axons, near, before, share, sent] = [undefined, [], [], new Map(), new Map(), new Map(), undefined, 1, undefined];
      over.paint();
    }
  };
}
