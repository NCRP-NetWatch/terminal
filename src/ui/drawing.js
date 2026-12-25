import { otherEnd, tipOf } from "../rules/projection.js";
import { between, boxOf, canvasLayer, draw, easeOut, GLIDE, inkReader, isCalm, lengthOf, meets, motion, resampled, reversed, traceOf } from "./engine.js";
import { signalLayer } from "./signals.js";

const REACH = 12;
const CROWD = 420;
const PACE = 0.85;
const RUN = { least: 200, most: 620 };
const FADES = [0.5, 0.25, 0.13];
const REST = 5200;
const GROW = 520;
const FRAME = 24;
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
  const over = canvasLayer("proj-layer proj-lights", (ctx, box) => { if (share === 1) paint(ctx, lit, box, { look: "bright" }); }, () => { if (!signals.running) rest(); });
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
    send();
    return false;
  });
  let plan;
  let ground = [];
  let lit = [];
  let marks = new Map();
  let axons = new Map();
  let before;
  let waiting = 0;
  let front = 1;
  let share = 1;
  let source;
  let signal;
  let sent;
  let due = 0;

  function paint(ctx, list, box, { strength, look = "parts" } = {}) {
    for (const mark of list) if (meets(mark.box, box)) for (const [path, style] of mark[look]) draw(ctx, path, style, strength);
  }

  function glide(ctx, box) {
    const moved = easeOut(share);
    const leaving = Math.max(0, 1 - share * 2.5);
    if (leaving) paint(ctx, before.gone, box, { strength: leaving });
    paint(ctx, before.fresh, box, { strength: moved });
    for (const { from, to, parts, span } of before.pairs) {
      if (!meets(span, box)) continue;
      const path = between(from, to, moved);
      for (const [, look] of parts) draw(ctx, path, look);
    }
  }

  const styled = (shapes, ...chain) => [false, true].map((on) => shapes.map(([path, part]) => [path, ink([on ? "traces traces-lit" : "traces"], ...chain, [part])]));

  function markOf(link, d) {
    const { inner, arrow } = kinds[link.kind];
    const path = new Path2D(d);
    const trace = traceOf(d);
    const shapes = [[path, "trace-case"], [path, "trace-line"], ...(inner ? [[path, "trace-inner"]] : [])];
    const lines = shapes.length;
    if (arrow) {
      const { x, y, turn } = tipOf(d);
      const tip = new Path2D();
      tip.addPath(new Path2D("M-5 -5L1 0L-5 5"), new DOMMatrix().translate(x, y).rotate(turn));
      shapes.push([tip, "trace-arrow"]);
    }
    const [parts, bright] = styled(shapes, ["trace", { kind: link.kind, tone: link.tone, quiet: link.quiet ? "" : undefined }]);
    return { trace, parts, bright, lines: parts.slice(0, lines), color: bright[1][1], box: boxOf(trace, REACH) };
  }

  function axonMark(axon) {
    const { body, strands, core, end } = axonOf(axon);
    const [parts, bright] = styled([[new Path2D(body), "axon"], ...strands.map((d) => [new Path2D(d), "axon-strand"]), [circleAt(end.x, end.y, 4.5), "axon-joint"]]);
    return { trace: traceOf(core), parts, bright, box: boxOf(traceOf(body.slice(0, -1)), REACH * 2) };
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
    const other = otherEnd(link, id);
    const wire = facing(plan.at.get(id), plan.at.get(other), marks.get(link).trace);
    const axon = plan.focus === id ? axons.get(plan.at.get(other).sector) : plan.focus === other && axons.get(plan.at.get(id).sector);
    if (!axon) return wire;
    return plan.focus === id ? [...axon.trace, ...wire] : [...wire, ...reversed(axon.trace)];
  }

  function spread(id, { within, fades = [1] }) {
    const runs = [];
    const reached = new Map([[id, 0]]);
    const used = new Set();
    let edge = [id];
    for (let hop = 0; edge.length && runs.length < CROWD && (within || hop < fades.length); hop += 1) {
      const strength = fades[hop] ?? 1;
      const next = [];
      for (const at of edge) for (const link of plan.near.get(at) ?? []) {
        if (used.has(link) || BROKEN.has(link.kind) || within && !within.has(link)) continue;
        used.add(link);
        const other = otherEnd(link, at);
        const points = wireOf(link, at);
        const length = lengthOf(points);
        const time = Math.min(RUN.most, Math.max(RUN.least, length / PACE));
        const delay = reached.get(at);
        runs.push({ points, length, color: marks.get(link).color.stroke, strength, delay, speed: length / time });
        if (reached.has(other)) continue;
        reached.set(other, delay + time);
        next.push(other);
      }
      edge = next;
    }
    return { runs, reached };
  }

  function send() {
    clearTimeout(due);
    if (!sent) return rest();
    const { from, to, links } = sent;
    due = setTimeout(() => {
      if (!signals.able) return;
      const { runs, reached } = spread(from, { within: new Set(links) });
      const { x, y, r } = plan.at.get(to);
      signals.send(runs, reached.has(to) ? [{ x, y, r, color: signal.stroke, strength: 0.8, delay: reached.get(to) }] : []);
    }, FRAME);
  }

  function rest() {
    clearTimeout(waiting);
    if (lit.length || !plan || isCalm()) return;
    waiting = setTimeout(() => {
      if (!over.shown) return;
      if (document.hidden) return rest();
      const firm = plan.links.filter(({ kind }) => !BROKEN.has(kind));
      const hub = plan.focus ?? firm[Math.floor(Math.random() * firm.length)]?.from;
      if (hub && signals.able) signals.send(spread(hub, { fades: FADES }).runs, []);
    }, REST);
  }

  function hush() {
    for (const timer of [waiting, due]) clearTimeout(timer);
    signals.stop();
  }

  const keyOf = ({ from, to, kind }) => [...[from, to].sort(), kind].join("\n");

  function glideFrom(old, lines) {
    const known = new Map(old.plan.links.map((link) => [keyOf(link), old.marks.get(link)]));
    const pairs = [];
    const fresh = [...axons.values(), ...lines];
    for (const link of plan.links) {
      const [mark, key] = [marks.get(link), keyOf(link)];
      const past = known.get(key);
      if (!past) {
        fresh.push(mark);
        continue;
      }
      known.delete(key);
      const [from, to] = [[old.plan, past], [plan, mark]].map(([{ at }, { trace }]) => resampled(facing(at.get(link.from), at.get(link.to), trace), SAMPLES));
      pairs.push({ from, to, parts: mark.lines, span: boxOf([...from, ...to], REACH) });
    }
    return { pairs, fresh, gone: [...old.past, ...known.values()] };
  }

  return {
    under: under.el,
    over: [over.el, signals.el],
    arrange(next, width, toneOf, { fresh, moving }) {
      const old = moving && !isCalm() && plan && { plan, marks, past: ground.slice(0, ground.length - marks.size) };
      this.clear();
      plan = next;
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
      if (front < 1) growth.start();
      if (share < 1) gliding.start();
      rest();
      return source;
    },
    light({ links, sectors, from, to }) {
      const next = [...sectors.map((sector) => axons.get(sector)).filter(Boolean), ...links.map((link) => marks.get(link))];
      if (next.length === lit.length && next.every((mark, index) => mark === lit[index])) return;
      hush();
      lit = next;
      sent = from && { from, to, links };
      if (share < 1) return;
      over.paint();
      send();
    },
    sharpen(scale) { for (const layer of [under, over]) layer.sharpen(scale); },
    clear() {
      hush();
      for (const moving of [growth, gliding]) moving.stop();
      [plan, ground, lit, marks, axons, before, share, sent] = [undefined, [], [], new Map(), new Map(), undefined, 1, undefined];
      over.paint();
    }
  };
}
