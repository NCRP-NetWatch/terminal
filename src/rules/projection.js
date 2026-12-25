import { sumOf } from "./format.js";

const RADIUS = { core: 54, lead: 32, node: 22, dot: 11 };
const PITCH = 54;
const EDGE = 16;
const HEAD = 34;
const CHAMFER = 9;
const LONGEST = 300;
const CELL = { x: 118, y: 78 };
const SHOWN = 8;
const LISTED = 30;
const MORE = 24;
const TAIL = 34;
const CAPTION = 36;
const LANE = 9;

const radiusOf = (node) => RADIUS[node?.size ?? "node"];
const pitchOf = (node) => Math.max(PITCH, 2 * radiusOf(node) + 10);
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const round = (value) => Math.round(value * 10) / 10;

const curve = (a, b, bend = 0.5) => {
  const mid = a.x + (b.x - a.x) * bend;
  return `M${round(a.x)} ${round(a.y)}C${round(mid)} ${round(a.y)} ${round(mid)} ${round(b.y)} ${round(b.x)} ${round(b.y)}`;
};

export function rail(points) {
  const path = [`M${round(points[0].x)} ${round(points[0].y)}`];
  for (let i = 1; i < points.length; i += 1) {
    const [from, at, to] = [points[i - 1], points[i], points[i + 1]];
    if (!to) {
      path.push(`L${round(at.x)} ${round(at.y)}`);
      continue;
    }
    const cut = (other) => {
      const length = Math.hypot(other.x - at.x, other.y - at.y) || 1;
      const step = Math.min(CHAMFER, length / 2);
      return { x: at.x + (other.x - at.x) / length * step, y: at.y + (other.y - at.y) / length * step };
    };
    const [start, end] = [cut(from), cut(to)];
    path.push(`L${round(start.x)} ${round(start.y)}L${round(end.x)} ${round(end.y)}`);
  }
  return path.join("");
}

const boundary = (from, to, r) => {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  return { x: from.x + (to.x - from.x) / length * r, y: from.y + (to.y - from.y) / length * r };
};

const rimOf = (spot, to) => {
  const drop = spot.side === "below" ? (to.y - spot.y) / (Math.hypot(to.x - spot.x, to.y - spot.y) || 1) : 0;
  return spot.r + 3 + (drop > 0.55 ? CAPTION * (drop - 0.55) / 0.45 : 0);
};

function arc(a, b, lift = 0.16) {
  const [from, to] = [boundary(a, b, rimOf(a, b)), boundary(b, a, rimOf(b, a))];
  const middle = { x: (from.x + to.x) / 2 - (to.y - from.y) * lift, y: (from.y + to.y) / 2 + (to.x - from.x) * lift };
  return `M${round(from.x)} ${round(from.y)}Q${round(middle.x)} ${round(middle.y)} ${round(to.x)} ${round(to.y)}`;
}

function sideways(a, b) {
  const sign = a.side === "left" ? 1 : -1;
  const [start, end] = [a, b].map((spot) => spot.x + sign * (spot.r + 3));
  const reach = (sign > 0 ? Math.max(start, end) : Math.min(start, end)) + sign * Math.min(38, 10 + Math.abs(b.y - a.y) / 7);
  return `M${round(start)} ${round(a.y)}C${round(reach)} ${round(a.y)} ${round(reach)} ${round(b.y)} ${round(end)} ${round(b.y)}`;
}

function busesOf(links, order) {
  const count = Map.groupBy(links.flatMap(({ from, to }) => [from, to]), (id) => id);
  const hubOf = ({ from, to }) => count.get(from).length > count.get(to).length ? from : to;
  const buses = [...Map.groupBy(links, (link) => `${hubOf(link)} ${link.kind}`).values()].map((group) => {
    const rows = group.flatMap(({ from, to }) => [order.get(from), order.get(to)]);
    return { group, hub: hubOf(group[0]), low: Math.min(...rows), high: Math.max(...rows) };
  }).toSorted((a, b) => (a.high - a.low) - (b.high - b.low));
  buses.forEach((bus, index) => {
    const taken = new Set(buses.slice(0, index).filter((other) => other.low <= bus.high && other.high >= bus.low).map(({ lane }) => lane));
    bus.lane = [...taken, -1].map((lane) => lane + 1).toSorted((a, b) => a - b).find((lane) => !taken.has(lane));
  });
  return buses;
}

const shownOf = (sector, open, base = SHOWN) => {
  const opened = open.get(sector.id) ?? 0;
  const limit = base + opened * MORE;
  const kept = sector.nodes.length > limit + 1 && new Set(sector.nodes.toSorted((a, b) => Boolean(a.faded) - Boolean(b.faded)).slice(0, limit));
  const nodes = kept ? sector.nodes.filter((node) => kept.has(node)) : sector.nodes;
  const hidden = sector.nodes.length - nodes.length;
  return { ...sector, nodes, hidden, tail: hidden || opened ? TAIL : 0 };
};
const tailOf = ({ id, hidden, tail }, spot) => tail ? [{ sector: id, hidden, ...spot }] : [];

function core({ focus, sectors, links }, width, open) {
  const at = new Map();
  const heads = [];
  const axons = [];
  const more = [];
  const shown = sectors.filter(({ nodes }) => nodes.length).map((sector) => shownOf(sector, open));
  const single = width < 780;
  const sides = [{ sign: 1, sectors: [], height: 0 }, { sign: -1, sectors: [], height: 0 }];
  for (const sector of shown) {
    const side = single || sides[0].height <= sides[1].height ? sides[0] : sides[1];
    sector.height = HEAD + sumOf(sector.nodes, pitchOf) + sector.tail;
    side.height += sector.height + (side.sectors.length ? 22 : 0);
    side.sectors.push(sector);
  }
  const height = Math.max(RADIUS.core * 2 + 110, sides[0].height, sides[1].height) + 2 * EDGE;
  const one = !sides[1].sectors.length;
  const x = one ? EDGE + RADIUS.core + 40 : width / 2;
  const middle = height / 2;
  at.set(focus.id, { x, y: middle, r: RADIUS.core, side: "below", w: one ? 2 * (x - EDGE) : 220 });
  const paths = new Map();
  const taps = new Map();
  const fan = clamp(width * 0.08, 62, 118);
  for (const { sign, sectors: placed, height: tall } of sides) {
    let y = middle - tall / 2;
    const order = new Map(placed.flatMap(({ nodes }) => nodes).map(({ id }, index) => [id, index]));
    const buses = busesOf(links.filter(({ from, to }) => order.has(from) && order.has(to)), order);
    const reach = buses.length ? 14 + LANE * (1 + Math.max(...buses.map(({ lane }) => lane))) : 0;
    const largest = Math.max(0, ...placed.flatMap(({ nodes }) => nodes).map(radiusOf));
    const joint = x + sign * (RADIUS.core + clamp(width * (one ? 0.16 : 0.1), reach ? 52 : 72, 190));
    const column = joint + sign * (fan + reach);
    const w = sign > 0 ? width - EDGE - column - RADIUS.node - 10 : column - EDGE - RADIUS.node - 10;
    for (const sector of placed) {
      const top = y;
      heads.push({ x: column - sign * RADIUS.node, y: y + 14, align: sign > 0 ? "start" : "end", label: sector.label, count: sector.nodes.length + sector.hidden, w: w + 2 * RADIUS.node });
      y += HEAD;
      const root = { x: joint, y: clamp(middle, top + HEAD + 20, top + sector.height - 24) };
      const spread = clamp((root.y - middle) / 240, -1, 1);
      const start = { x: x + sign * Math.cos(spread) * RADIUS.core * 0.6, y: middle + Math.sin(spread) * RADIUS.core * 0.6 };
      if (!sector.apart) axons.push({ start, end: root, sector: sector.id });
      for (const node of sector.nodes) {
        const pitch = pitchOf(node);
        const r = radiusOf(node);
        const place = { x: column, y: y + pitch / 2, r, side: sign > 0 ? "right" : "left", w, sector: sector.id };
        at.set(node.id, place);
        paths.set(node.id, [root, { x: column - sign * (reach ? largest + reach : r + 4), y: place.y }, { x: column - sign * (r + 4), y: place.y }]);
        y += pitch;
      }
      more.push(...tailOf(sector, { x: column, y: y + 14, side: sign > 0 ? "right" : "left" }));
      y += sector.tail + 22;
    }
    for (const { group, hub, lane } of buses) {
      const bus = column - sign * (largest + 14 + LANE * lane);
      for (const link of group) {
        const [a, b] = [at.get(link.from), at.get(link.to)];
        if (!a || !b) continue;
        const port = (spot, other, id) => {
          const off = Math.sign(other.y - spot.y) * (id === hub ? Math.max(5, 15 - 5 * lane) : 9);
          return { x: column - sign * (Math.sqrt((spot.r + 4) ** 2 - off ** 2)), y: spot.y + off };
        };
        const [start, end] = [port(a, b, link.from), port(b, a, link.to)];
        taps.set(link, rail([start, { x: bus, y: start.y }, { x: bus, y: end.y }, end]));
      }
    }
  }
  const clear = RADIUS.core + 62;
  const meanOf = ({ from, to }) => (at.get(from).y + at.get(to).y) / 2;
  const passes = new Map();
  for (const over of [true, false]) links
    .filter(({ from, to }) => at.has(from) && at.has(to) && at.get(from).side !== at.get(to).side && from !== focus.id && to !== focus.id)
    .filter((link) => Math.abs(meanOf(link) - middle) < clear && meanOf(link) < middle === over)
    .toSorted((a, b) => Math.abs(meanOf(a) - middle) - Math.abs(meanOf(b) - middle))
    .forEach((link, index) => passes.set(link, middle + (over ? -1 : 1.25) * (RADIUS.core + 44 + LANE * index)));
  const across = (link) => {
    const [a, b] = [at.get(link.from), at.get(link.to)];
    const [p, q] = [boundary(a, { x, y: a.y }, a.r + 4), boundary(b, { x, y: b.y }, b.r + 4)];
    const y = passes.get(link) ?? (p.y + q.y) / 2;
    const [near, far] = [(x - p.x) * 0.55, (x - q.x) * 0.55];
    return `M${round(p.x)} ${round(p.y)}C${round(p.x + near)} ${round(p.y)} ${round(x - near * 0.7)} ${round(y)} ${round(x)} ${round(y)}S${round(q.x + far)} ${round(q.y)} ${round(q.x)} ${round(q.y)}`;
  };
  const path = (link) => {
    const { from, to } = link;
    if (from === focus.id) {
      const [root, bend, end] = paths.get(to);
      return `${curve(root, bend)}L${round(end.x)} ${round(end.y)}`;
    }
    if (to === focus.id) {
      const [root, bend, end] = paths.get(from);
      return `M${round(end.x)} ${round(end.y)}${curve(bend, root).replace("M", "L")}`;
    }
    return taps.get(link) ?? across(link);
  };
  return { height, at, heads, axons, more, path };
}

function tiers({ roots, branches }, width, open) {
  const at = new Map();
  const more = [];
  const rowsOf = (branch, base) => shownOf({ id: branch.office?.id ?? branch.label, nodes: branch.rows }, open, base);
  const paths = new Map();
  const wired = branches.filter((branch) => !branch.apart);
  const lanes = clamp(Math.floor((width - 2 * EDGE) / 250), 1, Math.max(1, wired.length));
  const lane = (width - 2 * EDGE) / lanes;
  const start = EDGE;
  const top = EDGE + RADIUS.lead + 12;
  const rootGap = 250;
  roots.forEach((node, index) => at.set(node.id, { x: width / 2 + (index - (roots.length - 1) / 2) * rootGap, y: top, r: RADIUS.lead + 6, side: "right", w: 190 }));
  let y = top + RADIUS.lead + 6;
  const spine = { x: width / 2, y };

  function column(branch, x, from, depth = 0) {
    const r = depth ? RADIUS.node : RADIUS.lead;
    const office = { x: x + r, y: from + r, r, side: "right", w: lane - 2 * r - 26 - depth * 34 };
    at.set(branch.office.id, office);
    let bottom = from + 2 * r + 12;
    const shown = rowsOf(branch, SHOWN);
    for (const node of shown.nodes) {
      const size = radiusOf(node);
      const pitch = pitchOf(node);
      const place = { x: office.x + 34 + size, y: bottom + pitch / 2, r: size, side: "right", w: lane - r - 34 - 2 * size - 26 - depth * 34 };
      at.set(node.id, place);
      paths.set(node.id, rail([{ x: office.x, y: office.y + r + 2 }, { x: office.x, y: place.y }, { x: place.x - size - 3, y: place.y }]));
      bottom += pitch;
    }
    more.push(...tailOf(shown, { x: office.x + 34 + RADIUS.node, y: bottom + 14, side: "right" }));
    bottom += shown.tail;
    for (const inner of branch.inner ?? []) {
      const nextTop = bottom + 10;
      const x2 = office.x + 34;
      paths.set(inner.office.id, rail([{ x: office.x, y: office.y + r + 2 }, { x: office.x, y: nextTop + RADIUS.node }, { x: x2 - 2, y: nextTop + RADIUS.node }]));
      bottom = column(inner, x2, nextTop, depth + 1);
    }
    return bottom;
  }

  const rows = Array.from({ length: Math.ceil(wired.length / lanes) }, (_, index) => wired.slice(index * lanes, (index + 1) * lanes));
  rows.forEach((row, index) => {
    const bus = y + (index ? 8 : 30);
    const from = bus + 26;
    const inset = (width - 2 * EDGE - row.length * lane) / (index ? Infinity : 2);
    let bottom = from;
    row.forEach((branch, slot) => {
      const x = start + inset + slot * lane;
      const head = { x: x + RADIUS.lead, y: from - 2 };
      if (roots.length) paths.set(branch.office.id, rail(index ? [spine, { x: spine.x, y: spine.y + 30 }, { x: 5, y: spine.y + 30 }, { x: 5, y: bus }, { x: head.x, y: bus }, head] : [spine, { x: spine.x, y: bus }, { x: head.x, y: bus }, head]));
      bottom = Math.max(bottom, column(branch, x, from));
    });
    y = bottom + 14;
  });

  const heads = [];
  for (const branch of branches.filter((entry) => entry.apart)) {
    heads.push({ x: start, y: y + 18, align: "start", label: branch.label, count: branch.rows.length, w: width - 2 * EDGE, line: true });
    const across = Math.max(1, Math.floor((width - 2 * EDGE) / 218));
    const shown = rowsOf(branch, LISTED);
    y += 42;
    shown.nodes.forEach((node, index) => at.set(node.id, { x: start + (index % across) * ((width - 2 * EDGE) / across) + radiusOf(node), y: y + Math.floor(index / across) * PITCH + PITCH / 2, r: radiusOf(node), side: "right", w: (width - 2 * EDGE) / across - 2 * radiusOf(node) - 24 }));
    y += Math.ceil(shown.nodes.length / across) * PITCH + 8;
    more.push(...tailOf(shown, { x: start, y: y + 6, side: "right" }));
    y += shown.tail;
  }
  return { height: y + EDGE, at, heads, axons: [], more, path: ({ from, to }) => paths.get(to) ?? paths.get(from) ?? arc(at.get(from), at.get(to)) };
}

function columns({ columns: groups, links }, width, open) {
  const at = new Map();
  const heads = [];
  const more = [];
  const shown = groups.filter(({ nodes }) => nodes.length).map((group) => shownOf(group, open, LISTED));
  const place = new Map();
  const near = Map.groupBy(links.flatMap(({ from, to }) => [[from, to], [to, from]]), ([id]) => id);
  const rank = (nodes) => nodes.forEach((node, index) => place.set(node.id, (index + 0.5) / nodes.length));
  shown.forEach(({ nodes }) => rank(nodes));
  for (let pass = 0; pass < 4; pass += 1) {
    for (const group of pass % 2 ? shown.toReversed() : shown) {
      if (group.fixed) continue;
      const weight = new Map(group.nodes.map((node) => {
        const linked = (near.get(node.id) ?? []).map(([, other]) => place.get(other)).filter((value) => value !== undefined);
        return [node.id, linked.length ? sumOf(linked, (value) => value) / linked.length : place.get(node.id)];
      }));
      group.nodes = group.nodes.toSorted((a, b) => weight.get(a.id) - weight.get(b.id));
      rank(group.nodes);
    }
  }
  const tall = Math.max(0, ...shown.map((group) => sumOf(group.nodes, pitchOf) + group.tail));
  const each = (width - 2 * EDGE) / shown.length;
  const label = clamp(each * 0.7 - 2 * RADIUS.node, 96, 260);
  shown.forEach((group, index) => {
    const x = EDGE + index * (width - 2 * EDGE - 2 * RADIUS.lead - 14 - label) / Math.max(1, shown.length - 1) + RADIUS.lead;
    heads.push({ x: x - RADIUS.node, y: EDGE + 12, align: "start", label: group.label, count: group.nodes.length + group.hidden, w: label + 60 });
    const own = sumOf(group.nodes, pitchOf) + group.tail;
    const slack = (tall - own) / Math.max(1, group.nodes.length) * 0.6;
    let y = EDGE + HEAD + 6 + (tall - own - slack * group.nodes.length) / 2;
    for (const node of group.nodes) {
      const pitch = pitchOf(node) + slack;
      at.set(node.id, { x, y: y + pitch / 2, r: radiusOf(node), side: "right", w: label, column: index });
      y += pitch;
    }
    more.push(...tailOf(group, { x, y: y + 14, side: "right" }));
  });
  const path = ({ from, to }) => {
    const [a, b] = [at.get(from), at.get(to)].sort((one, two) => one.column - two.column);
    if (a.column === b.column) return sideways(a, b);
    const out = { x: a.x + a.r + a.w + 12, y: a.y };
    return curve(out, { x: b.x - b.r - 4, y: b.y });
  };
  return { height: tall + HEAD + 2 * EDGE + 10, at, heads, axons: [], more, path, ports: links.filter(({ from, to }) => at.has(from) && at.has(to) && at.get(from).column !== at.get(to).column).map(({ from, to }) => at.get(from).column < at.get(to).column ? from : to) };
}

export function spreadOf(values) {
  const steps = [...new Set(values)].sort((a, b) => a - b);
  const span = steps.at(-1) - steps[0] || 1;
  const last = Math.max(1, steps.length - 1);
  return new Map(steps.map((value, index) => [value, steps.length === 1 ? 0.5 : 0.35 * (value - steps[0]) / span + 0.65 * index / last]));
}

function lanes({ lanes: groups, ticks = [], now }, width) {
  const at = new Map();
  const bands = [];
  const gutter = clamp(width * 0.14, 128, 184);
  const label = clamp(width * 0.15, 124, 190);
  const shown = groups.filter(({ nodes }) => nodes.length);
  const timed = shown.flatMap(({ nodes }) => nodes);
  const spread = spreadOf([...timed.flatMap(({ at: value, until }) => [value, until]), ...ticks.map((tick) => tick.at), now].filter((value) => value !== undefined && value !== null));
  const left = EDGE + gutter + RADIUS.lead;
  const right = width - EDGE - RADIUS.node - 12;
  const xOf = (value) => left + spread.get(value) * (right - left);
  let y = EDGE + (ticks.length ? 30 : 6);
  for (const lane of shown) {
    const top = y;
    const rows = [];
    for (const node of lane.nodes.toSorted((a, b) => a.at - b.at)) {
      const r = radiusOf(node);
      const x = xOf(node.at);
      const side = x + r + label > width - EDGE ? "left" : "right";
      const until = node.until !== undefined && node.until !== null ? xOf(node.until) : x;
      const box = side === "right" ? [x - r - 6, Math.max(until, x + r + label)] : [x - r - label - 6, Math.max(until, x + r)];
      let row = rows.findIndex((taken) => taken.every(({ box: [start, end] }) => box[1] < start || box[0] > end));
      if (row < 0) row = rows.push([]) - 1;
      const spot = { x, y: top + 8 + row * PITCH + PITCH / 2, r, side, w: label - 12, until: until > x + r ? until : undefined };
      rows[row].push({ box, spot });
      at.set(node.id, spot);
    }
    for (const row of rows) row.forEach(({ spot }, index) => {
      if (spot.side === "right") spot.w = Math.max(spot.w, Math.min(LONGEST, (row[index + 1]?.box[0] ?? width - EDGE) - spot.x - spot.r - 22));
    });
    y = top + 16 + rows.length * PITCH;
    bands.push({ y: top, height: y - top, label: lane.label, icon: lane.icon, count: lane.nodes.length, w: gutter });
  }
  let taken = -Infinity;
  const marks = ticks.map((tick) => ({ ...tick, x: xOf(tick.at) })).filter(({ x }) => x - taken >= 104 && (taken = x));
  const path = ({ from, to }) => {
    const [a, b] = [at.get(from), at.get(to)];
    if (Math.abs(a.y - b.y) < 2) return arc(a, b, a.x < b.x ? -0.12 : 0.12);
    const down = b.y > a.y ? 1 : -1;
    const [p, q] = [{ x: a.x, y: a.y + down * (a.r + 3) }, { x: b.x, y: b.y - down * (b.r + 3) }];
    const mid = (p.y + q.y) / 2;
    return `M${round(p.x)} ${round(p.y)}C${round(p.x)} ${round(mid)} ${round(q.x)} ${round(mid)} ${round(q.x)} ${round(q.y)}`;
  };
  return { height: y + EDGE, at, heads: [], bands, marks, now: now === undefined ? undefined : xOf(now), axons: [], more: [], path };
}

function settle(spots, springs, { cx, cy, rx, ry }, passes) {
  for (let pass = 0; pass < passes; pass += 1) {
    const heat = 1 - pass / passes;
    const reach = springs.length ? Infinity : 1;
    for (const [a, b, rest] of springs) {
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const length = Math.sqrt(dx * dx + dy * dy) || 1;
      const pull = (length - rest) / length * 0.12 * heat;
      a.x += dx * pull; b.x -= dx * pull; a.y += dy * pull; b.y -= dy * pull;
    }
    for (let i = 0; i < spots.length; i += 1) {
      const a = spots[i];
      for (let j = i + 1; j < spots.length; j += 1) {
        const b = spots[j];
        const dx = (b.x - a.x) / CELL.x || 0.01;
        const dy = (b.y - a.y) / CELL.y || 0.01;
        const square = dx * dx + dy * dy;
        if (square >= reach || a.fixed && b.fixed) continue;
        const gap = Math.sqrt(square);
        const push = (gap < 1 ? (1 - gap) / gap / 2 : 0) + (springs.length ? Math.min(0.2, 0.05 * heat / square) / gap : 0);
        const [x, y] = [dx * push * CELL.x, dy * push * CELL.y];
        if (!a.fixed) { a.x -= x; a.y -= y; }
        if (!b.fixed) { b.x += x; b.y += y; }
      }
    }
    for (const spot of spots) {
      if (spot.fixed) continue;
      const far = Math.hypot((spot.x - cx) / rx, (spot.y - cy) / ry);
      if (far > 1) { spot.x = cx + (spot.x - cx) / far; spot.y = cy + (spot.y - cy) / far; }
    }
  }
}

function net({ nodes, links }, width) {
  const tall = clamp(160 + nodes.length * 21, 360, 940);
  const bounds = { cx: width / 2, cy: tall / 2 + EDGE, rx: width / 2 - 80, ry: tall / 2 - 44 };
  const count = Map.groupBy(links.flatMap(({ from, to }) => [from, to]), (id) => id);
  const spots = nodes.toSorted((a, b) => (count.get(b.id)?.length ?? 0) - (count.get(a.id)?.length ?? 0)).map((node, index) => {
    const reach = Math.sqrt((index + 0.5) / nodes.length) * 0.9;
    return { id: node.id, r: radiusOf(node), x: bounds.cx + Math.cos(index * 2.399963) * bounds.rx * reach, y: bounds.cy + Math.sin(index * 2.399963) * bounds.ry * reach };
  });
  const byId = new Map(spots.map((spot) => [spot.id, spot]));
  settle(spots, links.map(({ from, to }) => [byId.get(from), byId.get(to), 150]), bounds, clamp(Math.round(16000 / nodes.length), 90, 260));
  for (const [axis, middle, reach] of [["x", bounds.cx, bounds.rx], ["y", bounds.cy, bounds.ry]]) {
    const far = Math.max(1, ...spots.map((spot) => Math.abs(spot[axis] - middle)));
    for (const spot of spots) spot[axis] = middle + (spot[axis] - middle) * clamp(reach / far, 1, 1.5);
  }
  settle(spots, [], bounds, 60);
  const at = new Map(spots.map(({ id, ...spot }) => [id, { ...spot, side: "below", w: 126 }]));
  return { height: tall + 2 * EDGE, at, heads: [], axons: [], more: [], path: ({ from, to }) => arc(at.get(from), at.get(to), 0.07) };
}

function ring({ rim, inner = [], links }, width) {
  const at = new Map();
  const label = clamp(width * 0.17, 120, 200);
  const count = rim.length;
  const tall = clamp(150 + count * 34, 380, 820);
  const [cx, cy] = [width / 2, tall / 2 + EDGE];
  const reach = { x: width / 2 - EDGE - label - RADIUS.lead, y: tall / 2 - RADIUS.lead - 26 };
  rim.forEach((node, index) => {
    const angle = -Math.PI / 2 + (index + 0.5) * 2 * Math.PI / count;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const shape = (value) => Math.sign(value) * Math.abs(value) ** 0.8;
    const side = Math.abs(cos) < 0.24 ? sin < 0 ? "above" : "below" : cos > 0 ? "right" : "left";
    at.set(node.id, { x: cx + shape(cos) * reach.x, y: cy + shape(sin) * reach.y, r: radiusOf(node), side, w: side === "above" || side === "below" ? 190 : label });
  });
  const near = Map.groupBy(links.flatMap(({ from, to }) => [[from, to], [to, from]]), ([id]) => id);
  const placed = inner.map((node, index) => {
    const linked = (near.get(node.id) ?? []).map(([, other]) => at.get(other)).filter(Boolean);
    const angle = index * 2.399963;
    const drift = Math.sqrt((index + 0.5) / inner.length);
    const free = { x: cx + Math.cos(angle) * reach.x * 0.55 * drift, y: cy + Math.sin(angle) * reach.y * 0.55 * drift };
    const pull = linked.length ? 0.28 : 0;
    return { node, r: radiusOf(node), x: free.x + pull * ((linked.length ? sumOf(linked, (p) => p.x) / linked.length : free.x) - free.x), y: free.y + pull * ((linked.length ? sumOf(linked, (p) => p.y) / linked.length : free.y) - free.y) };
  });
  settle([...placed, ...[...at.values()].map(({ x, y }) => ({ x, y, fixed: true }))], [], { cx, cy, rx: reach.x * 0.66, ry: reach.y * 0.62 }, 80);
  for (const { node, r, x, y } of placed) at.set(node.id, { x, y, r, side: "below", w: 140 });
  const path = ({ from, to }) => {
    const [a, b] = [at.get(from), at.get(to)];
    const [p, q] = [boundary(a, { x: cx, y: cy }, a.r + 4), boundary(b, { x: cx, y: cy }, b.r + 4)];
    if (inner.some(({ id }) => id === from || id === to)) return arc(a, b, 0.08);
    return `M${round(p.x)} ${round(p.y)}Q${round(cx + ((p.x + q.x) / 2 - cx) * 0.4)} ${round(cy + ((p.y + q.y) / 2 - cy) * 0.4)} ${round(q.x)} ${round(q.y)}`;
  };
  return { height: tall + 2 * EDGE, at, heads: [], axons: [], more: [], path, orbit: { cx, cy, rx: reach.x, ry: reach.y } };
}

const LAYOUTS = { core, tiers, columns, lanes, ring, net };
const PARTS = {
  core: ({ focus, sectors }) => [focus, ...sectors.flatMap(({ nodes }) => nodes)],
  tiers: ({ roots, branches }) => [...roots, ...branches.flatMap(function nodesOf(branch) { return [...(branch.office ? [branch.office] : []), ...branch.rows, ...(branch.inner ?? []).flatMap(nodesOf)]; })],
  columns: ({ columns: groups }) => groups.flatMap(({ nodes }) => nodes),
  lanes: ({ lanes: groups }) => groups.flatMap(({ nodes }) => nodes),
  ring: ({ rim, inner = [] }) => [...rim, ...inner],
  net: ({ nodes }) => nodes
};

export const nodesIn = (model) => PARTS[model.layout](model);

const STRUCTURE = ["layout", "focus", "sectors", "roots", "branches", "office", "rows", "inner", "apart", "columns", "lanes", "rim", "nodes", "links", "ticks", "now", "id", "size", "label", "icon", "fixed", "from", "to", "beside", "at", "until", "kind", "tone", "quiet", "words", "note"];
const LIMITED = ["core", "tiers", "columns"];
export const structureOf = (model) => JSON.stringify(model, LIMITED.includes(model.layout) ? [...STRUCTURE, "faded"] : STRUCTURE);

const UNSURE = 1.01;
const ONWARD = "One step further";

export function routeBetween(links, start, end) {
  const near = Map.groupBy(links.flatMap((link) => [[link.from, link], [link.to, link]]), ([id]) => id);
  const best = new Map([[start, { cost: 0 }]]);
  const open = new Set([start]);
  while (open.size) {
    const at = [...open].reduce((least, id) => best.get(id).cost < best.get(least).cost ? id : least);
    if (at === end) break;
    open.delete(at);
    for (const [, link] of near.get(at) ?? []) {
      const other = link.from === at ? link.to : link.from;
      const cost = best.get(at).cost + (link.kind === "suspected" ? UNSURE : 1);
      if (cost >= (best.get(other)?.cost ?? Infinity)) continue;
      best.set(other, { cost, link, back: at });
      open.add(other);
    }
  }
  if (start === end || !best.has(end)) return null;
  const route = { ids: [end], links: [] };
  for (let step = best.get(end); step.link; step = best.get(step.back)) {
    route.ids.unshift(step.back);
    route.links.unshift(step.link);
  }
  return route;
}

export function centeredOn(model, id, wordOf) {
  const nodes = new Map(nodesIn(model).map((node) => [node.id, node]));
  const links = model.links.filter(({ from, to }) => from !== to && nodes.has(from) && nodes.has(to));
  const placed = new Set([id]);
  const sectors = new Map();
  const add = (label, other, apart) => {
    if (placed.has(other)) return;
    placed.add(other);
    if (!sectors.has(label)) sectors.set(label, { id: label, label, apart, nodes: [] });
    const { size, ...node } = nodes.get(other);
    sectors.get(label).nodes.push(size === "core" ? { ...node, size: "lead" } : nodes.get(other));
  };
  const step = (from, act) => { for (const link of links) if (from.has(link.from) !== from.has(link.to)) act(link, from.has(link.from) ? link.to : link.from); };
  step(new Set([id]), (link, other) => add(wordOf(link, id), other));
  step(new Set(placed), (link, other) => add(ONWARD, other, true));
  return { layout: "core", names: model.names, note: model.note, focus: { ...nodes.get(id), size: "core" }, sectors: [...sectors.values()], links: links.filter(({ from, to }) => placed.has(from) && placed.has(to)) };
}

export function roomiest(model, { width, height }, open) {
  const least = Math.max(480, width);
  if (model.layout !== "tiers") return least;
  const sizes = [1, 1.3, 1.6, 2, 2.5].map((times) => Math.round(least * times));
  const fitOf = (across) => Math.min(width / across, height / projectionOf(model, across, open).height);
  return sizes.reduce((best, across) => {
    const fit = fitOf(across);
    return fit > best.fit * 1.04 ? { across, fit } : best;
  }, { across: least, fit: 0 }).across;
}

const NUMBER = /-?\d+(?:\.\d+)?/g;
export function tipOf(path) {
  const [x0, y0, x, y] = path.match(NUMBER).slice(-4).map(Number);
  const turn = Math.atan2(y - y0, x - x0);
  return { x: x - 9 * Math.cos(turn), y: y - 9 * Math.sin(turn), turn: turn * 180 / Math.PI };
}

const DIRECTIONS = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
export function neighbour(at, id, key) {
  const [dx, dy] = DIRECTIONS[key] ?? [];
  const from = at.get(id);
  if (dx === undefined || !from) return null;
  let best = null;
  let least = Infinity;
  for (const [other, { x, y }] of at) {
    const [ahead, aside] = [(x - from.x) * dx + (y - from.y) * dy, Math.abs((x - from.x) * dy) + Math.abs((y - from.y) * dx)];
    const cost = ahead + 2.5 * aside;
    if (ahead > 4 && cost < least) [best, least] = [other, cost];
  }
  return best;
}

export function projectionOf(model, width, open = new Map()) {
  const held = new Set(nodesIn(model).map(({ id }) => id));
  const links = model.links.filter(({ from, to }) => held.has(from) && held.has(to));
  const plan = LAYOUTS[model.layout]({ ...model, links }, Math.max(480, width), open);
  const drawn = links.filter(({ from, to }) => plan.at.has(from) && plan.at.has(to));
  return { ...plan, focus: model.focus?.id, links: drawn, paths: drawn.map(plan.path) };
}
