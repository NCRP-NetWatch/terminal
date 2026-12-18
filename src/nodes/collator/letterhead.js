import { fetchText, getRankTone, loadBadge, renderBadgeSvg } from "../../badges/badges.js";
import { element, toned } from "../../ui/dom.js";
import { parseMarkdown } from "../../rules/markdown.js";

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

const HEADING_SCALE = [1.4, 1.2, 1.05];
const CODE_SCALE = 0.9;
const fontOf = ({ family, weight }, size, marks = {}) => `${marks.italic ? "italic " : ""}${marks.bold ? 700 : weight} ${marks.code ? size * CODE_SCALE : size}px ${family}`;
const decorOf = (marks) => [marks.underline && "underline", marks.strike && "line-through"].filter(Boolean).join(" ");
const sameMarks = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function measurer(style, size = style.size) {
  return (text, marks) => {
    context.font = fontOf(style, size, marks);
    context.letterSpacing = `${style.spacing}px`;
    return context.measureText(text).width;
  };
}

function flow(runs, width, measure) {
  const words = [[]];
  for (const { insert, attributes = {} } of runs) for (const piece of insert.split(/(\s+)/)) {
    if (/^\s+$/.test(piece)) words.push([]);
    else if (piece) words.at(-1).push({ text: piece, marks: attributes });
  }
  const lines = [[]];
  let used = 0;
  for (const word of words.filter((parts) => parts.length)) {
    const size = word.reduce((sum, part) => sum + measure(part.text, part.marks), 0);
    const line = lines.at(-1);
    const space = line.length ? measure(" ", line.at(-1).marks) : 0;
    if (line.length && used + space + size > width) {
      lines.push([...word]);
      used = size;
      continue;
    }
    if (space) line.push({ text: " ", marks: sameMarks(line.at(-1).marks, word[0].marks) ? word[0].marks : {} });
    line.push(...word);
    used += space + size;
  }
  return lines.map((segments) => segments.reduce((merged, segment) => (sameMarks(merged.at(-1)?.marks, segment.marks) ? merged.at(-1).text += segment.text : merged.push({ ...segment }), merged), []));
}

function bodyLines(body, width, style) {
  const lines = [];
  const measure = measurer(style);
  const add = (runs, { indent = 0, size = style.size, marks, marker, bar, shade } = {}) => flow(marks ? runs.map((run) => ({ ...run, attributes: { ...run.attributes, ...marks } })) : runs, width - indent, measurer(style, size)).forEach((segments, index) => lines.push({ segments, indent, size, bar, shade, marker: index ? undefined : marker }));
  const widthOf = (runs) => runs.reduce((sum, run) => sum + measure(run.insert, run.attributes), 0);
  function table(block) {
    const rows = [block.head.map((cell) => cell.map((run) => ({ ...run, attributes: { ...run.attributes, bold: true } }))), ...block.rows];
    const count = Math.max(...rows.map((row) => row.length));
    const gap = style.size;
    const natural = Array.from({ length: count }, (_, column) => Math.max(style.size * 2, ...rows.map((row) => widthOf(row[column] ?? []))));
    const scale = Math.min(1, (width - gap * (count - 1)) / natural.reduce((sum, value) => sum + value, 0));
    const widths = natural.map((value) => value * scale);
    const xs = widths.map((_, column) => widths.slice(0, column).reduce((sum, value) => sum + value + gap, 0));
    rows.forEach((row, index) => {
      const cells = widths.map((cellWidth, column) => flow(row[column] ?? [], cellWidth, measure));
      const height = Math.max(1, ...cells.map((cell) => cell.length));
      for (let line = 0; line < height; line += 1) lines.push({ cells: cells.map((cell, column) => ({ x: xs[column], segments: cell[line] ?? [] })), under: !index && line === height - 1 && xs.at(-1) + widths.at(-1) });
    });
  }
  const list = (block, depth = 1) => block.items.forEach((item, index) => {
    add(item.runs, { indent: depth * style.size * 1.5, marker: block.ordered ? `${block.start + index}.` : "•" });
    item.lists.forEach((child) => list(child, depth + 1));
  });
  const BLOCKS = {
    heading: (block) => add(block.runs, { size: style.size * HEADING_SCALE[block.level - 1], marks: { bold: true } }),
    paragraph: (block) => block.lines.forEach((runs) => add(runs)),
    quote: (block) => block.lines.forEach((runs) => add(runs, { indent: style.size, bar: true })),
    code: (block) => block.text.split("\n").forEach((text) => {
      const [, lead, rest] = text.match(/^(\s*)(.*)$/);
      add(rest ? [{ insert: rest }] : [], { indent: style.size * 0.5 + measure(lead, { code: true }), marks: { code: true }, shade: width });
    }),
    rule: () => lines.push({ segments: [], rule: width }),
    list,
    table
  };
  for (const block of parseMarkdown(body)) {
    for (let gap = 0; gap < block.gap; gap += 1) lines.push({ segments: [] });
    BLOCKS[block.type](block);
  }
  return lines;
}

function svgElement(tag, attributes, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) if (value || value === 0) node.setAttribute(name, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

function writeLines(group, lines, x, y, style) {
  group.setAttribute("font-family", style.family);
  group.setAttribute("font-size", style.size);
  const span = (size) => ({ text: value, marks }) => Object.keys(marks).length ? svgElement("tspan", { "font-weight": marks.bold && 700, "font-style": marks.italic && "italic", "text-decoration": decorOf(marks), "font-size": marks.code && size * CODE_SCALE, fill: marks.code && style.code }, value) : value;
  for (const { segments = [], cells, indent = 0, size = style.size, bar, shade, marker, rule, under } of lines) {
    const base = y + size;
    const height = size * style.lead;
    if (shade) group.append(svgElement("rect", { x, y, width: shade, height, "fill-opacity": 0.08 }));
    if (rule) group.append(svgElement("rect", { x, y: base - size * 0.35, width: rule, height: 1.5, "fill-opacity": 0.5 }));
    if (under) group.append(svgElement("rect", { x, y: base + (height - size) / 2, width: under, height: 1, "fill-opacity": 0.5 }));
    if (bar) group.append(svgElement("rect", { x: x + indent - size * 0.6, y, width: 3, height, "fill-opacity": 0.5 }));
    if (marker) group.append(svgElement("text", { x: x + indent - size * 0.4, y: base, "text-anchor": "end" }, marker));
    for (const cell of cells ?? [{ x: indent, segments }]) {
      if (!cell.segments.length) continue;
      const text = svgElement("text", { x: x + cell.x, y: base, "font-size": size !== style.size && size });
      text.append(...cell.segments.map(span(size)));
      group.append(text);
    }
    y += height;
  }
  return y;
}

function placeText(svg, title, body, text) {
  const [x, y, width, height] = boxOf(svg.querySelector('[data-slot="text"]'));
  const [subjectEl, bodyEl] = ["subject", "body"].map((name) => svg.querySelector(`[data-slot="${name}"]`));
  const [subject, style] = [styleOf(subjectEl), { ...styleOf(bodyEl), ...text, code: getComputedStyle(document.documentElement).getPropertyValue("--blue-hi").trim() }];
  const top = writeLines(subjectEl, flow([{ insert: title.toUpperCase() }], width, measurer(subject)).map((segments) => ({ segments })), x, y, subject) + subject.size;
  return Math.max(0, writeLines(bodyEl, bodyLines(body, width, style), x, top, style) - y - height);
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
  const badge = await loadBadge(letterhead.rank_key, letterhead.badge_nodes ?? letterhead.badge_node) ?? await loadBadge("gatehouse");
  const badgeEl = parseSvg(renderBadgeSvg(badge.svgText, { "[AGENT NAME]": letterhead.agent_name }));
  BOX.forEach((name) => badgeEl.setAttribute(name, slot.getAttribute(name)));
  slot.replaceWith(badgeEl);
}

export async function renderLetter({ letterhead, font, size, title, body, date, reference, marking }) {
  const text = { family: letterFonts().get(font) ?? letterFonts().get(LETTER_TEXT.font), size: Math.min(LETTER_TEXT.max, Math.max(LETTER_TEXT.min, Number(size) || LETTER_TEXT.size)) };
  const [template] = await Promise.all([fetchText(TEMPLATE_URL), ...[...FACES, ...["400", "700", "italic 400"].map((face) => `${face} ${text.size}px ${text.family}`)].map((face) => document.fonts.load(face))]);
  const values = { "[DATE]": date, "[REFERENCE]": reference, "[RANK NAME]": letterhead.rank, "[AGENT NAME]": letterhead.agent_name };
  const svg = parseSvg(renderBadgeSvg(template.replaceAll("#RANK_INK#", inkOf(getRankTone(letterhead.rank_key))), values));
  await placeBadge(svg.querySelector('[data-slot="badge"]'), letterhead);
  placeMarking(svg.querySelector('[data-slot="marking"]'), marking);
  grow(svg, placeText(svg, title, body, text));
  return new XMLSerializer().serializeToString(svg);
}
