import { isCalm, overlay } from "./engine.js";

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
    else if (data.began === turn) canvas.style.visibility = "";
    else if (data.done === turn) owner?.finish();
  };
  worker.postMessage({ surface }, [surface]);
  return state;
}

export function signalLayer(name, frameEl, onRest) {
  const el = overlay(name);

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
      const view = runs.length + ripples.length && this.able && visible();
      if (!view) return false;
      if (owner !== layer) owner?.stop();
      const { left, top, width, height, scale } = view;
      const ratio = Math.min(CLEAREST, devicePixelRatio) * scale;
      const box = Object.fromEntries(Object.entries({ left, top, width, height }).map(([side, value]) => [side, `${value}px`]));
      const place = Object.values(box).join(" ");
      if (gpu.place !== place || gpu.canvas.parentNode !== el) {
        Object.assign(gpu.canvas.style, box, { visibility: "hidden" });
        el.append(gpu.canvas);
        gpu.place = place;
      }
      owner = layer;
      turn += 1;
      gpu.worker.postMessage({ runs, ripples, turn, view: [left, top, width, height], across: Math.round(width * ratio), down: Math.round(height * ratio) });
      return true;
    }
  };
  return layer;
}
