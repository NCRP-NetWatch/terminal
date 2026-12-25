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

const TILE = 512;
const SHARPEST = 2;
const FRAME = 24;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const ruler = document.createElementNS("http://www.w3.org/2000/svg", "path");

export function lengthOf(d) {
  ruler.setAttribute("d", d);
  return ruler.getTotalLength();
}

const inks = new Map();
const nestOf = (chain) => {
  const nested = chain.map(([name, data = {}]) => {
    const node = document.createElementNS(ruler.namespaceURI, "g");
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
  const probe = document.createElementNS(ruler.namespaceURI, "svg");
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

export function draw(ctx, path, { stroke, fill, width, dash, alpha }) {
  ctx.globalAlpha = alpha;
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

export function canvasLayer(name, paint, onShow) {
  const el = document.createElement("div");
  el.className = name;
  el.setAttribute("aria-hidden", "true");
  const tiles = new Map();
  let width = 0;

  function render(tile) {
    const scale = Math.min(SHARPEST, devicePixelRatio);
    const { canvas, ctx, top, bottom } = tile;
    const [across, down] = [width, bottom - top].map((size) => Math.round(size * scale));
    if (canvas.width !== across || canvas.height !== down) Object.assign(canvas, { width: across, height: down });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, across, down);
    ctx.setTransform(scale, 0, 0, scale, 0, -top * scale);
    ctx.lineJoin = "round";
    paint(ctx, top, bottom);
  }

  const watch = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      const tile = tiles.get(target);
      if (!tile || tile.shown === isIntersecting) continue;
      tile.shown = isIntersecting;
      if (isIntersecting) render(tile);
      else target.width = 0;
    }
    if (entries.some(({ isIntersecting }) => isIntersecting)) onShow?.();
  }, { rootMargin: `${TILE}px` });

  return {
    el,
    get shown() { return [...tiles.values()].some((tile) => tile.shown); },
    size(across, height) {
      width = across;
      const count = Math.ceil(height / TILE);
      const kept = [...tiles.values()];
      for (const { canvas } of kept.slice(count)) {
        watch.unobserve(canvas);
        tiles.delete(canvas);
        canvas.remove();
      }
      for (let index = 0; index < count; index += 1) {
        const tile = kept[index] ?? { canvas: document.createElement("canvas"), top: index * TILE, shown: false };
        tile.bottom = Math.min(height, tile.top + TILE);
        tile.canvas.style.height = `${tile.bottom - tile.top}px`;
        if (kept[index]) continue;
        tile.ctx = tile.canvas.getContext("2d");
        tiles.set(tile.canvas, tile);
        el.append(tile.canvas);
        watch.observe(tile.canvas);
      }
    },
    paint(top = 0, bottom = Infinity) {
      for (const tile of tiles.values()) if (tile.shown && tile.top < bottom && tile.bottom > top) render(tile);
    }
  };
}

export function motion(step) {
  let frame = 0;
  let began;
  let last;
  const tick = (now) => {
    began ??= now;
    const due = last === undefined || now - last >= FRAME;
    if (due) last = now;
    frame = !due || step(now - began) ? requestAnimationFrame(tick) : 0;
  };
  return {
    get allowed() { return !calm.matches; },
    start() {
      this.stop();
      frame = requestAnimationFrame(tick);
    },
    stop() {
      cancelAnimationFrame(frame);
      [frame, began, last] = [0, undefined, undefined];
    }
  };
}
