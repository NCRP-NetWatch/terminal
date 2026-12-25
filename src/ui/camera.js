import { easeOut, isCalm, motion } from "./engine.js";

const FLIGHT = 460;
const SETTLED = 140;
const NEAREST = 2.5;
const DRAG = 4;
const EDGE = 24;

export function createCamera(frameEl, fieldEl, gridEl, onSettle) {
  let on = false;
  let view = { x: 0, y: 0, z: 1 };
  let size = { width: 1, height: 1 };
  let least = 0.2;
  let timer;
  let path;
  let dragged = false;
  const held = new Map();
  const flight = motion((time) => {
    const share = Math.min(1, time / FLIGHT);
    const [moved, { from, to }] = [easeOut(share), path];
    const z = from.z * (to.z / from.z) ** moved;
    const part = Math.abs(to.z - from.z) < 0.001 ? moved : (z - from.z) / (to.z - from.z);
    apply({ x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part, z });
    return share < 1;
  });

  const frame = () => ({ width: frameEl.clientWidth, height: frameEl.clientHeight });

  function keptIn({ x, y, z }) {
    const { width, height } = frame();
    const within = (value, room, span) => span <= room - 2 * EDGE ? Math.min(Math.max(value, EDGE), room - span - EDGE) : Math.min(EDGE + room / 3, Math.max(room - span - EDGE - room / 3, value));
    return { x: within(x, width, size.width * z), y: within(y, height, size.height * z), z };
  }

  function apply(next) {
    view = next;
    fieldEl.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`;
    gridEl.style.transform = `translate(${view.x * 0.3 % 46.96}px, ${view.y * 0.3 % 93.91}px)`;
    frameEl.toggleAttribute("data-moving", true);
    clearTimeout(timer);
    timer = setTimeout(settle, SETTLED);
  }

  function settle() {
    frameEl.removeAttribute("data-moving");
    frameEl.dataset.reach = view.z < 0.45 ? "far" : view.z < 0.7 ? "mid" : "near";
    onSettle(view.z);
  }

  function fly(to) {
    const target = keptIn(to);
    flight.stop();
    if (isCalm()) return apply(target);
    path = { from: view, to: target };
    flight.start();
  }

  function zoom(factor, point, smooth) {
    const { width, height } = frame();
    const { x, y } = point ?? { x: width / 2, y: height / 2 };
    const z = Math.min(NEAREST, Math.max(least, view.z * factor));
    const next = { x: x - (x - view.x) * z / view.z, y: y - (y - view.y) * z / view.z, z };
    if (smooth) return fly(next);
    flight.stop();
    apply(keptIn(next));
  }

  const pointOf = (event) => {
    const { left, top } = frameEl.getBoundingClientRect();
    return { x: event.clientX - left - frameEl.clientLeft, y: event.clientY - top - frameEl.clientTop };
  };

  frameEl.addEventListener("wheel", (event) => {
    if (!on) return;
    event.preventDefault();
    const lines = event.deltaMode === 1 ? 30 : 1;
    zoom(Math.exp(-event.deltaY * lines * (event.ctrlKey ? 0.01 : 0.0016)), pointOf(event));
  }, { passive: false });
  frameEl.addEventListener("pointerdown", (event) => {
    if (!on || event.button || event.target.closest("button") && event.pointerType === "mouse") return;
    if (!held.size) dragged = false;
    held.set(event.pointerId, { ...pointOf(event), start: pointOf(event) });
  });
  frameEl.addEventListener("pointermove", (event) => {
    const last = held.get(event.pointerId);
    if (!last) return;
    const [point, other] = [pointOf(event), [...held].find(([id]) => id !== event.pointerId)?.[1]];
    if (!dragged && !other && Math.hypot(point.x - last.start.x, point.y - last.start.y) < DRAG) return;
    if (!dragged) frameEl.setPointerCapture(event.pointerId);
    dragged = true;
    flight.stop();
    if (other) zoom(Math.hypot(point.x - other.x, point.y - other.y) / (Math.hypot(last.x - other.x, last.y - other.y) || 1), { x: (point.x + other.x) / 2, y: (point.y + other.y) / 2 });
    else apply(keptIn({ x: view.x + point.x - last.x, y: view.y + point.y - last.y, z: view.z }));
    held.set(event.pointerId, { ...last, ...point });
  });
  for (const name of ["pointerup", "pointercancel"]) frameEl.addEventListener(name, (event) => held.delete(event.pointerId));
  frameEl.addEventListener("click", (event) => {
    if (!dragged) return;
    dragged = false;
    event.stopPropagation();
  }, true);

  function whole() {
    const { width, height } = frame();
    const z = Math.min(1.4, (width - 2 * EDGE) / size.width, (height - 2 * EDGE) / size.height);
    least = Math.min(0.5, z * 0.8);
    return { x: (width - size.width * z) / 2, y: (height - size.height * z) / 2, z };
  }

  return {
    get on() { return on; },
    fit(width, height, smooth) {
      size = { width, height };
      const target = whole();
      if (smooth) return fly(target);
      flight.stop();
      apply(target);
    },
    zoom: (factor) => zoom(factor, null, true),
    reveal({ x, y }) {
      const { width, height } = frame();
      const [left, top] = [view.x + x * view.z, view.y + y * view.z];
      if (view.z >= 0.7 && left > width * 0.12 && left < width * 0.88 && top > height * 0.12 && top < height * 0.88) return;
      const z = Math.max(view.z, 0.9);
      fly({ x: width / 2 - x * z, y: height / 2 - y * z, z });
    },
    start() { on = true; },
    stop() {
      on = false;
      flight.stop();
      clearTimeout(timer);
      held.clear();
      for (const node of [fieldEl, gridEl]) node.style.transform = "";
      frameEl.removeAttribute("data-moving");
      delete frameEl.dataset.reach;
      onSettle(1);
    }
  };
}
