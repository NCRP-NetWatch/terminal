import { isCalm } from "./engine.js";

const TAIL = 64;
const RIPPLE = 460;
const MARGIN = 160;
const CLEAREST = 2;

let gpu;
let owner;
let turn = 0;

function wake() {
  const canvas = document.createElement("canvas");
  if (!canvas.transferControlToOffscreen) return { able: false };
  const surface = canvas.transferControlToOffscreen();
  const worker = new Worker(new URL("./signal-worker.js", import.meta.url), { type: "module" });
  const state = { canvas, worker, able: undefined };
  const fail = () => {
    state.able = false;
    canvas.remove();
    owner?.finish();
    worker.terminate();
  };
  worker.onerror = fail;
  worker.onmessage = ({ data }) => {
    if (data.able === false) fail();
    else if (data.able) state.able = true;
    else if (data.done === turn) owner?.finish();
  };
  worker.postMessage({ surface }, [surface]);
  return state;
}

const shades = new Map();
let palette;
function rgbOf(color) {
  if (!shades.has(color)) {
    palette ??= Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
    palette.fillStyle = color;
    palette.fillRect(0, 0, 1, 1);
    shades.set(color, [...palette.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((value) => value / 255));
  }
  return shades.get(color);
}

export const lengthOf = (points) => {
  let total = 0;
  for (let index = 2; index < points.length; index += 2) total += Math.hypot(points[index] - points[index - 2], points[index + 1] - points[index - 1]);
  return total;
};

function marksOf(runs, ripples) {
  const marks = [];
  let ends = 0;
  for (const { points, color, strength, delay, speed } of runs) {
    const look = [...rgbOf(color), strength];
    const length = lengthOf(points);
    let along = 0;
    for (let index = 2; index < points.length; index += 2) {
      const [ax, ay, bx, by] = [points[index - 2], points[index - 1], points[index], points[index + 1]];
      const next = along + Math.hypot(bx - ax, by - ay);
      marks.push(ax, ay, bx, by, along, next, length, delay, ...look, speed, 0);
      along = next;
    }
    ends = Math.max(ends, delay + (length + TAIL) / speed);
  }
  for (const { x, y, r, color, strength, delay } of ripples) {
    marks.push(x, y, r, 0, 0, 0, 0, delay, ...rgbOf(color), strength, 1 / RIPPLE, 1);
    ends = Math.max(ends, delay + RIPPLE);
  }
  return { marks: new Float32Array(marks), ends };
}

export function signalLayer(name, frameEl, onRest) {
  const el = document.createElement("div");
  el.className = name;
  el.setAttribute("aria-hidden", "true");

  function visible() {
    const [own, frame] = [el, frameEl].map((node) => node.getBoundingClientRect());
    const scale = own.width / el.offsetWidth;
    const [left, top] = [Math.max(-MARGIN, frame.left, own.left), Math.max(-MARGIN, frame.top, own.top)];
    const [right, bottom] = [Math.min(innerWidth + MARGIN, frame.right, own.right), Math.min(innerHeight + MARGIN, frame.bottom, own.bottom)];
    if (!(right > left && bottom > top)) return null;
    return { left: Math.floor((left - own.left) / scale), top: Math.floor((top - own.top) / scale), width: Math.ceil((right - left) / scale), height: Math.ceil((bottom - top) / scale), scale };
  }

  function release() {
    if (owner !== layer) return;
    owner = undefined;
    turn += 1;
  }

  const layer = {
    el,
    get running() { return owner === layer; },
    get able() {
      if (isCalm()) return false;
      gpu ??= wake();
      return gpu.able !== false;
    },
    stop() {
      if (owner === layer) gpu.worker.postMessage({});
      release();
    },
    finish() {
      release();
      onRest();
    },
    send(runs, ripples) {
      const view = runs.length && this.able && visible();
      if (!view) return false;
      if (owner !== layer) owner?.stop();
      const { left, top, width, height, scale } = view;
      const ratio = Math.min(CLEAREST, devicePixelRatio) * scale;
      const { marks, ends } = marksOf(runs, ripples);
      owner = layer;
      turn += 1;
      const place = [left, top, width, height].join(" ");
      if (gpu.place !== place) Object.assign(gpu.canvas.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
      gpu.place = place;
      if (gpu.canvas.parentNode !== el) el.append(gpu.canvas);
      gpu.worker.postMessage({ marks, ends, turn, view: [left, top, width, height], across: Math.round(width * ratio), down: Math.round(height * ratio) }, [marks.buffer]);
      return true;
    }
  };
  return layer;
}
