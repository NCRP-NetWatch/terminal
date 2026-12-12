import { fetchText, getRankTone, loadBadge, renderBadgeSvg } from "../../badges/badges.js";
import { element, toned } from "../../ui/dom.js";

const TEMPLATE_URL = new URL("../../../assets/brand/letterhead.svg", import.meta.url).href;
const SVG_NS = "http://www.w3.org/2000/svg";
const BOX = ["x", "y", "width", "height"];
const FACES = ["400 16px Rajdhani", "700 16px Rajdhani"];
const FONT_PROPERTY = /^--(font-|tone-face$)/;
export const LETTER_TEXT = { font: "Rajdhani", size: 28, min: 18, max: 40 };
const context = document.createElement("canvas").getContext("2d");
let fonts;
const parseSvg = (text) => new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
const boxOf = (node) => BOX.map((name) => Number(node.getAttribute(name)));

function inkOf(tone) {
  const probe = document.body.appendChild(toned(element("span", "data-label"), tone));
  const ink = getComputedStyle(probe).color;
  probe.remove();
  return ink;
}

function readRules(sheet) {
  try {
    return [...sheet.cssRules];
  } catch {
    return [];
  }
}

export function letterFonts() {
  if (fonts) return fonts;
  const stacks = new Map();
  for (const { style } of [...document.styleSheets].flatMap(readRules)) {
    for (const name of [...(style ?? [])].filter((name) => FONT_PROPERTY.test(name))) {
      const stack = style.getPropertyValue(name).trim();
      if (stack !== "initial" && !stack.includes("var(")) stacks.set(stack.split(",")[0].replace(/["']/g, "").trim(), stack);
    }
  }
  return fonts = new Map([...stacks].sort(([a], [b]) => a.localeCompare(b)));
}

function styleOf(group) {
  const read = (name) => group.getAttribute(name);
  return { family: read("font-family"), weight: read("font-weight"), size: Number(read("font-size")), spacing: Number(read("letter-spacing") ?? 0), lead: Number(read("data-lead") ?? 1) };
}

function measurer({ family, weight, size, spacing }) {
  context.font = `${weight} ${size}px ${family}`;
  context.letterSpacing = `${spacing}px`;
  return (text) => context.measureText(text).width;
}

function wrap(text, width, style) {
  const widthOf = measurer(style);
  return text.split("\n").flatMap((paragraph) => {
    const lines = [];
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const joined = `${lines.at(-1)} ${word}`;
      if (lines.length && widthOf(joined) <= width) lines[lines.length - 1] = joined;
      else lines.push(word);
    }
    return lines.length ? lines : [""];
  });
}

function svgElement(tag, attributes, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

function writeLines(group, lines, x, y, style) {
  group.setAttribute("font-family", style.family);
  group.setAttribute("font-size", style.size);
  group.append(...lines.map((line, index) => svgElement("text", { x, y: y + style.size * (style.lead * index + 1) }, line)));
  return y + style.size * style.lead * lines.length;
}

function placeText(svg, title, body, text) {
  const [x, y, width, height] = boxOf(svg.querySelector('[data-slot="text"]'));
  const [subjectEl, bodyEl] = ["subject", "body"].map((name) => svg.querySelector(`[data-slot="${name}"]`));
  const [subject, style] = [styleOf(subjectEl), { ...styleOf(bodyEl), ...text }];
  const top = writeLines(subjectEl, wrap(title.toUpperCase(), width, subject), x, y, subject) + subject.size;
  return Math.max(0, writeLines(bodyEl, wrap(body, width, style), x, top, style) - y - height);
}

function grow(svg, extra) {
  const [left, top, width, height] = svg.getAttribute("viewBox").split(" ").map(Number);
  svg.setAttribute("viewBox", `${left} ${top} ${width} ${height + extra}`);
  for (const node of svg.querySelectorAll("[data-stretch]")) node.setAttribute("height", Number(node.getAttribute("height")) + extra);
  for (const node of svg.querySelectorAll("[data-shift]")) node.setAttribute("transform", `translate(0 ${extra})`);
}

function placeMarking(slot, spec) {
  if (!spec) return;
  const ink = inkOf(spec.tone);
  const label = spec.marking.toUpperCase();
  const width = measurer(styleOf(slot))(label) + 32;
  slot.append(
    svgElement("rect", { x: -width, y: -17, width, height: 34, fill: ink, "fill-opacity": 0.1, stroke: ink, "stroke-width": 1.5 }),
    svgElement("rect", { x: -width, y: -17, width: 4, height: 34, fill: ink }),
    svgElement("text", { x: 18 - width, y: 6, fill: ink }, label)
  );
}

async function placeBadge(slot, letterhead) {
  const badge = await loadBadge(letterhead.rank_key) ?? await loadBadge("gatehouse");
  const badgeEl = parseSvg(renderBadgeSvg(badge.svgText, { "[AGENT NAME]": letterhead.agent_name }));
  BOX.forEach((name) => badgeEl.setAttribute(name, slot.getAttribute(name)));
  slot.replaceWith(badgeEl);
}

export async function renderLetter({ letterhead, font, size, title, body, date, reference, marking }) {
  const text = { family: letterFonts().get(font) ?? letterFonts().get(LETTER_TEXT.font), size: Math.min(LETTER_TEXT.max, Math.max(LETTER_TEXT.min, Number(size) || LETTER_TEXT.size)) };
  const [template] = await Promise.all([fetchText(TEMPLATE_URL), ...[...FACES, `400 ${text.size}px ${text.family}`].map((face) => document.fonts.load(face))]);
  const values = { "[DATE]": date, "[REFERENCE]": reference, "[RANK NAME]": letterhead.rank, "[AGENT NAME]": letterhead.agent_name };
  const svg = parseSvg(renderBadgeSvg(template.replaceAll("#RANK_INK#", inkOf(getRankTone(letterhead.rank_key))), values));
  await placeBadge(svg.querySelector('[data-slot="badge"]'), letterhead);
  placeMarking(svg.querySelector('[data-slot="marking"]'), marking);
  grow(svg, placeText(svg, title, body, text));
  return new XMLSerializer().serializeToString(svg);
}
