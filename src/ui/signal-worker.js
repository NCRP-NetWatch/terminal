const STRIDE = 14;
const TAIL = 64;
const RIPPLE = 460;

const VERTEX = `#version 300 es
layout(location = 0) in vec2 corner;
layout(location = 1) in vec4 line;
layout(location = 2) in vec4 run;
layout(location = 3) in vec4 look;
layout(location = 4) in vec2 pace;
uniform vec4 view;
uniform float time;
out vec2 at;
flat out vec4 color;
flat out vec2 state;
void main() {
  float age = time - run.w;
  bool ripple = pace.y > 0.5;
  float head = age * pace.x;
  vec2 spot;
  if (ripple) {
    float reach = line.z + 3.0 + 13.0 * head;
    at = corner * (reach + 3.0);
    spot = line.xy + at;
    state = vec2(1.0 - head, reach);
  } else {
    vec2 step = line.zw - line.xy;
    vec2 dir = step / max(length(step), 0.001);
    float share = corner.x * 0.5 + 0.5;
    at = vec2(head - mix(run.x, run.y, share), corner.y * 7.0);
    spot = mix(line.xy, line.zw, share) + vec2(-dir.y, dir.x) * at.y;
    state = vec2(-1.0, 0.0);
  }
  color = look;
  bool gone = age < 0.0 || (ripple ? head > 1.0 : head < run.x || head > run.y + ${TAIL}.0);
  vec2 place = (spot - view.xy) / view.zw * 2.0 - 1.0;
  gl_Position = gone ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(place.x, -place.y, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 at;
flat in vec4 color;
flat in vec2 state;
out vec4 shade;
void main() {
  float light;
  float heat;
  if (state.x >= 0.0) {
    float edge = 1.0 - smoothstep(0.5, 1.6, abs(length(at) - state.y));
    float part = fract(atan(at.y, at.x) / 6.2831853 * 6.0);
    light = edge * smoothstep(0.06, 0.1, part) * smoothstep(0.94, 0.9, part) * state.x * state.x;
    heat = state.x * 0.4;
  } else {
    float left = clamp(1.0 - at.x / ${TAIL}.0, 0.0, 1.0);
    float across = abs(at.y);
    float core = (1.0 - smoothstep(0.7, 1.6, across)) * left * left;
    float skirt = 0.2 * exp(-across * across / 9.0) * left * left * left;
    float spark = 1.0 - smoothstep(1.6, 3.0, length(vec2(at.x - 3.0, at.y)));
    light = at.x < 0.0 ? 0.0 : max(max(core, skirt), spark);
    heat = max(spark, left * left * 0.7);
  }
  float alpha = light * color.a;
  shade = vec4(mix(color.rgb, vec3(1.0), heat) * alpha, alpha);
}`;

const shades = new Map();
let palette;
function rgbOf(color) {
  if (!shades.has(color)) {
    palette ??= new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
    palette.fillStyle = color;
    palette.fillRect(0, 0, 1, 1);
    shades.set(color, [...palette.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((value) => value / 255));
  }
  return shades.get(color);
}

function marksOf({ runs, ripples }) {
  const marks = [];
  let ends = 0;
  for (const { points, length, color, strength, delay, speed } of runs) {
    let along = 0;
    for (let index = 2; index < points.length; index += 2) {
      const [ax, ay, bx, by] = points.slice(index - 2, index + 2);
      const next = along + Math.hypot(bx - ax, by - ay);
      marks.push(ax, ay, bx, by, along, next, length, delay, ...rgbOf(color), strength, speed, 0);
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

let gl;
let canvas;
let uniforms;
let run;
let frame = 0;

function begin(surface) {
  canvas = surface;
  gl = self.requestAnimationFrame && canvas.getContext("webgl2", { antialias: false, depth: false, failIfMajorPerformanceCaveat: true });
  if (!gl) return false;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error(gl.getProgramInfoLog(program));
    return false;
  }
  gl.useProgram(program);
  const [corners, instances] = [gl.createBuffer(), gl.createBuffer()];
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, instances);
  [[4, 0], [4, 4], [4, 8], [2, 12]].forEach(([size, from], index) => {
    gl.enableVertexAttribArray(index + 1);
    gl.vertexAttribPointer(index + 1, size, gl.FLOAT, false, STRIDE * 4, from * 4);
    gl.vertexAttribDivisor(index + 1, 1);
  });
  gl.enable(gl.BLEND);
  gl.blendEquation(gl.MAX);
  uniforms = Object.fromEntries(["view", "time"].map((name) => [name, gl.getUniformLocation(program, name)]));
  canvas.addEventListener("webglcontextlost", () => {
    cancelAnimationFrame(frame);
    postMessage({ able: false });
  });
  return true;
}

function draw(now) {
  run.began ??= now;
  const time = now - run.began;
  gl.clear(gl.COLOR_BUFFER_BIT);
  if (time >= run.ends) return postMessage({ done: run.turn });
  gl.uniform1f(uniforms.time, time);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, run.count);
  if (!time) postMessage({ began: run.turn });
  frame = requestAnimationFrame(draw);
}

self.onmessage = ({ data }) => {
  if (data.surface) return postMessage({ able: begin(data.surface) });
  cancelAnimationFrame(frame);
  if (!data.runs) return gl.clear(gl.COLOR_BUFFER_BIT);
  const { marks, ends } = marksOf(data);
  run = { ends, turn: data.turn, count: marks.length / STRIDE };
  Object.assign(canvas, { width: data.across, height: data.down });
  gl.viewport(0, 0, data.across, data.down);
  gl.bufferData(gl.ARRAY_BUFFER, marks, gl.DYNAMIC_DRAW);
  gl.uniform4f(uniforms.view, ...data.view);
  frame = requestAnimationFrame(draw);
};
