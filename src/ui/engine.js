export function layered(svg, moving) {
  const [defs, ...parts] = svg.children;
  const layers = [svg];
  let still;
  const layerFor = (part) => {
    const lone = part.matches(moving);
    if (still && !lone) return still;
    const layer = svg.cloneNode(false);
    if (lone) layer.classList.add(...part.classList);
    layers.push(layer);
    still = lone ? null : layer;
    return layer;
  };
  const placed = parts.filter((part) => !part.matches("metadata")).map((part) => [part, layerFor(part)]);
  for (const [part, layer] of placed) {
    if (part.matches(moving)) part.removeAttribute("class");
    layer.append(part);
  }
  svg.replaceChildren(defs);
  svg.after(...layers.slice(1));
  for (const layer of layers) layer.classList.add("stage-layer");
}

const SVG = "http://www.w3.org/2000/svg";
const TILE = 512;
const SHARPEST = 3;
const CURVED = 14;
const COMMANDS = /([MLCSQ])([^MLCSQ]*)/g;
const NUMBER = /-?\d+(?:\.\d+)?/g;
export const GLIDE = 460;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

export const isCalm = () => calm.matches;
export const easeOut = (time) => 1 - (1 - time) ** 3;
export const meets = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

export function boxOf(points, reach = 0) {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (let index = 0; index < points.length; index += 2) {
    box.left = Math.min(box.left, points[index] - reach);
    box.right = Math.max(box.right, points[index] + reach);
    box.top = Math.min(box.top, points[index + 1] - reach);
    box.bottom = Math.max(box.bottom, points[index + 1] + reach);
  }
  return box;
}

export function traceOf(d) {
  const points = [];
  let [x, y, held] = [0, 0, null];
  for (const [, command, rest] of d.matchAll(COMMANDS)) {
    const values = rest.match(NUMBER).map(Number);
    if (command === "M" || command === "L") {
      points.push(...values);
    } else {
      const [ex, ey] = values.slice(-2);
      const [ax, ay, bx, by] = command === "C" ? values
        : command === "S" ? [2 * x - held[0], 2 * y - held[1], ...values]
          : [x + (values[0] - x) * 2 / 3, y + (values[1] - y) * 2 / 3, ex + (values[0] - ex) * 2 / 3, ey + (values[1] - ey) * 2 / 3];
      const steps = Math.min(28, Math.max(5, Math.ceil((Math.hypot(ax - x, ay - y) + Math.hypot(bx - ax, by - ay) + Math.hypot(ex - bx, ey - by)) / CURVED)));
      for (let step = 1; step <= steps; step += 1) {
        const t = step / steps;
        const [p, q, r, s] = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
        points.push(p * x + q * ax + r * bx + s * ex, p * y + q * ay + r * by + s * ey);
      }
      held = [bx, by];
    }
    [x, y] = points.slice(-2);
  }
  return points;
}

export const reversed = (points) => points.map((_, index) => points[points.length - 2 - index + 2 * (index % 2)]);

function distances(points) {
  const along = [0];
  for (let index = 2; index < points.length; index += 2) along.push(along.at(-1) + Math.hypot(points[index] - points[index - 2], points[index + 1] - points[index - 1]));
  return along;
}

export const lengthOf = (points) => distances(points).at(-1);

export function resampled(points, count) {
  const along = distances(points);
  const even = new Float32Array(count * 2);
  let part = 1;
  for (let index = 0; index < count; index += 1) {
    const target = along.at(-1) * index / (count - 1);
    while (part < along.length - 1 && along[part] < target) part += 1;
    const share = (target - along[part - 1]) / (along[part] - along[part - 1] || 1);
    for (const axis of [0, 1]) even[index * 2 + axis] = points[part * 2 - 2 + axis] + (points[part * 2 + axis] - points[part * 2 - 2 + axis]) * share;
  }
  return even;
}

export function between(from, to, share) {
  const path = new Path2D();
  for (let index = 0; index < from.length; index += 2) path.lineTo(from[index] + (to[index] - from[index]) * share, from[index + 1] + (to[index + 1] - from[index + 1]) * share);
  return path;
}

const inks = new Map();
const nestOf = (chain) => {
  const nested = chain.map(([name, data = {}]) => {
    const node = document.createElementNS(SVG, "g");
    node.setAttribute("class", name);
    for (const [field, value] of Object.entries(data)) if (value !== undefined) node.dataset[field] = value;
    return node;
  });
  nested.reduce((outer, inner) => (outer.append(inner), inner));
  return nested;
};

export function inkReader(hostEl, name) {
  let known;
  let wanted = [];
  const probe = document.createElementNS(SVG, "svg");
  probe.setAttribute("class", name);
  probe.style.display = "none";
  return {
    scope(name) { known = inks.get(name) ?? inks.set(name, new Map()).get(name); },
    of(...chain) {
      const key = JSON.stringify(chain);
      if (!known.has(key)) {
        known.set(key, {});
        wanted.push([known.get(key), nestOf(chain)]);
      }
      return known.get(key);
    },
    read() {
      if (!wanted.length) return;
      probe.replaceChildren(...wanted.map(([, [outer]]) => outer));
      hostEl.append(probe);
      for (const [ink, nested] of wanted) {
        const { stroke, fill, strokeWidth, strokeDasharray } = getComputedStyle(nested.at(-1));
        Object.assign(ink, {
          stroke: stroke !== "none" && stroke, fill: fill !== "none" && fill, width: parseFloat(strokeWidth),
          dash: strokeDasharray === "none" ? [] : strokeDasharray.split(",").map(parseFloat),
          alpha: nested.reduce((total, node) => total * Number(getComputedStyle(node).opacity), 1)
        });
      }
      probe.remove();
      wanted = [];
    }
  };
}

export function draw(ctx, path, { stroke, fill, width, dash, alpha }, strength = 1) {
  ctx.globalAlpha = alpha * strength;
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill(path);
  }
  if (!stroke) return;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.stroke(path);
}

export function overlay(name) {
  const el = document.createElement("div");
  el.className = name;
  el.setAttribute("aria-hidden", "true");
  return el;
}

export function canvasLayer(name, paint, onShow) {
  const el = overlay(name);
  const tiles = new Map();
  let zoom = 1;

  function render(tile) {
    const scale = Math.min(SHARPEST, devicePixelRatio * zoom);
    const { canvas, ctx, box } = tile;
    const [across, down] = [box.right - box.left, box.bottom - box.top].map((size) => Math.round(size * scale));
    if (canvas.width !== across || canvas.height !== down) Object.assign(canvas, { width: across, height: down });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, across, down);
    ctx.setTransform(scale, 0, 0, scale, -box.left * scale, -box.top * scale);
    ctx.lineJoin = "round";
    paint(ctx, box);
  }

  const watch = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      const tile = tiles.get(target.dataset.tile);
      if (!tile || tile.shown === isIntersecting) continue;
      tile.shown = isIntersecting;
      if (isIntersecting) render(tile);
      else target.width = 0;
    }
    if (entries.some(({ isIntersecting }) => isIntersecting)) onShow?.();
  }, { rootMargin: `${TILE / 2}px`, scrollMargin: `${TILE / 2}px` });

  return {
    el,
    get shown() { return [...tiles.values()].some((tile) => tile.shown); },
    size(width, height) {
      const wanted = new Set();
      for (let top = 0; top < height; top += TILE) for (let left = 0; left < width; left += TILE) {
        const key = `${left} ${top}`;
        wanted.add(key);
        const tile = tiles.get(key) ?? { canvas: document.createElement("canvas"), shown: false };
        tile.box = { left, top, right: Math.min(width, left + TILE), bottom: Math.min(height, top + TILE) };
        Object.assign(tile.canvas.style, { left: `${left}px`, top: `${top}px`, width: `${tile.box.right - left}px`, height: `${tile.box.bottom - top}px` });
        if (tiles.has(key)) continue;
        tile.canvas.dataset.tile = key;
        tile.ctx = tile.canvas.getContext("2d");
        tiles.set(key, tile);
        el.append(tile.canvas);
        watch.observe(tile.canvas);
      }
      for (const [key, { canvas }] of tiles) {
        if (wanted.has(key)) continue;
        watch.unobserve(canvas);
        tiles.delete(key);
        canvas.remove();
      }
    },
    sharpen(scale) {
      if (scale === zoom) return;
      zoom = scale;
      this.paint();
    },
    paint() {
      for (const tile of tiles.values()) if (tile.shown) render(tile);
    }
  };
}

export function motion(step) {
  let frame = 0;
  let began;
  const tick = (now) => {
    began ??= now;
    frame = requestAnimationFrame(tick);
    if (!step(now - began)) stop();
  };
  function stop() {
    cancelAnimationFrame(frame);
    [frame, began] = [0, undefined];
  }
  return {
    start() {
      stop();
      frame = requestAnimationFrame(tick);
    },
    stop
  };
}
