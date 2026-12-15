import { bareUrlAt, isDivider, lineKind, mergeRuns, parseInline, parseMarkdown, safeHref, sameRuns } from "./markdown.js";

const INLINE = ["link", "underline", "strike", "bold", "italic", "code"];
const SPECIAL = /[\\`*_~[\]<]/g;
const SYNTAX = { underline: "__", strike: "~~", bold: "**" };

const line = (ops, runs, attributes) => ops.push(...runs, attributes ? { insert: "\n", attributes } : { insert: "\n" });
const rowId = () => `row-${Math.random().toString(36).slice(2, 6)}`;
const padRow = (row, width) => Array.from({ length: width }, (_, index) => row[index] ?? []);
const listOps = (ops, list, indent = 0) => list.items.forEach((item) => {
  line(ops, item.runs, { list: list.ordered ? "ordered" : "bullet", ...(indent && { indent }) });
  item.lists.forEach((child) => listOps(ops, child, indent + 1));
});

const BLOCK_OPS = {
  heading: (ops, block) => line(ops, block.runs, { header: block.level }),
  paragraph: (ops, block) => block.lines.forEach((runs) => line(ops, runs)),
  quote: (ops, block) => block.lines.forEach((runs) => line(ops, runs, { blockquote: true })),
  code: (ops, block) => block.text.split("\n").forEach((text) => line(ops, text ? [{ insert: text }] : [], { "code-block": true })),
  rule: (ops) => ops.push({ insert: { divider: true } }),
  list: listOps,
  table: (ops, { head, rows }) => {
    const width = Math.max(head.length, ...rows.map((row) => row.length));
    for (const row of [head, ...rows]) {
      const table = rowId();
      padRow(row, width).forEach((runs) => line(ops, runs, { table }));
    }
  }
};

export function markdownToDelta(source) {
  const ops = [];
  for (const block of parseMarkdown(source)) {
    for (let index = 0; index < block.gap; index += 1) ops.push({ insert: "\n" });
    BLOCK_OPS[block.type](ops, block);
  }
  if (ops.length && typeof ops.at(-1).insert !== "string") ops.push({ insert: "\n" });
  return { ops };
}

const encodeHref = (href) => href.replace(/\s/g, encodeURIComponent);

function marksOf(attributes = {}) {
  const marks = {};
  for (const mark of INLINE) if (attributes[mark]) marks[mark] = mark === "link" ? safeHref(attributes.link) && encodeHref(safeHref(attributes.link)) : true;
  if (!marks.link) delete marks.link;
  return marks;
}

function linkify(runs) {
  return runs.flatMap((run) => {
    if (run.attributes?.link || run.attributes?.code) return [run];
    const pieces = [];
    let from = 0;
    for (const { index } of run.insert.matchAll(/https?:\/\//gi)) {
      const url = index >= from && bareUrlAt(run.insert, index);
      if (!url) continue;
      pieces.push({ insert: run.insert.slice(from, index), attributes: run.attributes }, { insert: url, attributes: { ...run.attributes, link: url } });
      from = index + url.length;
    }
    return [...pieces, { insert: run.insert.slice(from), attributes: run.attributes }].filter((piece) => piece.insert);
  });
}

const shared = (a = {}, b = {}) => Object.fromEntries(Object.entries(a).filter(([mark, value]) => mark !== "code" && b[mark] === value));

function expel(runs) {
  return mergeRuns(runs.flatMap((run, index) => {
    if (!run.attributes || run.attributes.code) return [run];
    const [, lead, core, trail] = run.insert.match(/^(\s*)(.*?)(\s*)$/s);
    const edge = (text, side, marks = run.attributes) => text && { insert: text, attributes: shared(marks, runs[index + side]?.attributes) };
    return core ? [edge(lead, -1), { insert: core, attributes: run.attributes }, edge(trail, 1)].filter(Boolean) : [edge(run.insert, 1, edge(run.insert, -1).attributes)];
  }));
}

const codeSpan = (text) => {
  const fence = "`".repeat(Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length)) + 1);
  const pad = /^[ `]|[ `]$/.test(text) && text.trim() ? " " : "";
  return `${fence}${pad}${text}${pad}${fence}`;
};
const escape = (text, pipes) => text.replace(pipes ? /[\\`*_~[\]<|]/g : SPECIAL, "\\$&");

function emit(runs, italic, escaped, pipes) {
  const stack = [];
  let out = "";
  const spanOf = (from, mark, value) => {
    let end = from;
    while (end < runs.length && runs[end].attributes?.[mark] === value) end += 1;
    return end - from;
  };
  const close = ({ mark, value }) => mark === "link" ? `](${value.replace(/[()<>\\|]/g, "\\$&")})` : SYNTAX[mark] ?? italic;
  runs.forEach((run, index) => {
    const marks = run.attributes ?? {};
    let keep = 0;
    while (keep < stack.length && marks[stack[keep].mark] === stack[keep].value) keep += 1;
    while (stack.length > keep) out += close(stack.pop());
    const opening = INLINE.filter((mark) => mark !== "code" && marks[mark] && !stack.some((open) => open.mark === mark)).sort((a, b) => spanOf(index, b, marks[b]) - spanOf(index, a, marks[a]));
    for (const mark of opening) {
      const value = marks[mark];
      const whole = mark === "link" && spanOf(index, mark, value) === 1 && run.insert === value && !/[<>]/.test(value) && Object.keys(marks).length === 1;
      if (whole) return void (out += `<${value}>`);
      out += mark === "link" ? "[" : SYNTAX[mark] ?? italic;
      stack.push({ mark, value });
    }
    out += marks.code ? codeSpan(run.insert) : escaped ? escape(run.insert, pipes) : run.insert;
  });
  while (stack.length) out += close(stack.pop());
  return out;
}

function inlineMarkdown(source, pipes = false) {
  const runs = expel(linkify(mergeRuns(source.map((run) => ({ insert: run.insert, attributes: marksOf(run.attributes) })))));
  const text = runs.map((run) => run.insert).join("");
  if (!runs.some((run) => run.attributes)) return (!pipes || !text.includes("|")) && sameRuns(parseInline(text), runs) ? text : escape(text, pipes);
  const attempts = [emit(runs, "*", false, pipes), emit(runs, "*", true, pipes), emit(runs, "_", true, pipes)];
  return attempts.find((attempt) => !(pipes && /(?<!\\)\|/.test(attempt)) && sameRuns(parseInline(attempt), runs)) ?? escape(text, pipes);
}

function linesOf({ ops }) {
  const lines = [];
  let runs = [];
  for (const { insert, attributes } of ops) {
    if (typeof insert !== "string") {
      if (insert?.divider) lines.push({ divider: true });
      continue;
    }
    insert.split("\n").forEach((text, index) => {
      if (index) {
        lines.push({ runs, format: attributes ?? {} });
        runs = [];
      }
      if (text) runs.push({ insert: text, attributes });
    });
  }
  if (runs.length) lines.push({ runs, format: {} });
  return lines;
}

const escapeLead = (text) => /^\s*\d/.test(text) ? text.replace(/^(\s*\d+)([.)])/, "$1\\$2") : text.replace(/^(\s*)(\S)/, "$1\\$2");
const fenced = (text, kind) => lineKind(text) === kind ? text : null;

export function deltaToMarkdown(delta) {
  const lines = linesOf(delta);
  const out = [];
  const blanks = new Set();
  let levels = [];
  for (let index = 0; index < lines.length; index += 1) {
    const { divider, runs = [], format = {} } = lines[index];
    if (!format.list) levels = [];
    if (divider) {
      out.push("---");
      continue;
    }
    if (format["code-block"]) {
      const code = [];
      for (; lines[index]?.format?.["code-block"]; index += 1) code.push(lines[index].runs.map((run) => run.insert).join(""));
      index -= 1;
      const fence = "`".repeat(Math.max(2, ...code.map((text) => text.match(/^ {0,3}(`*)/)[1].length)) + 1);
      out.push(fence, ...code, fence);
      continue;
    }
    if (format.table) {
      const rows = [];
      for (; lines[index]?.format?.table; index += 1) {
        if (rows.at(-1)?.id !== lines[index].format.table) rows.push({ id: lines[index].format.table, cells: [] });
        rows.at(-1).cells.push(inlineMarkdown(lines[index].runs, true).trim());
      }
      index -= 1;
      const width = Math.max(...rows.map((row) => row.cells.length));
      const row = (cells) => `| ${Array.from({ length: width }, (_, at) => cells[at] ?? "").join(" | ")} |`;
      out.push(row(rows[0].cells), row(Array(width).fill("---")), ...rows.slice(1).map(({ cells }) => row(cells)));
      continue;
    }
    const text = runs.some((run) => run.insert.trim()) ? inlineMarkdown(runs) : "";
    if (!text) blanks.add(out.length);
    if (format.list) {
      const depth = Math.min(format.indent ?? 0, levels.length);
      const ordered = format.list === "ordered";
      const number = levels[depth]?.ordered === ordered ? levels[depth].number + 1 : 1;
      levels = levels.slice(0, depth);
      const marker = ordered ? `${number}.` : "-";
      const lead = `${" ".repeat(levels.reduce((sum, level) => sum + level.width, 0))}${marker} `;
      levels.push({ ordered, number, width: marker.length + 1 });
      out.push(fenced(lead + text.trimStart(), "list") ?? lead + escapeLead(text.trimStart()));
    } else if (format.header) out.push(text.trim() ? `${"#".repeat(Math.min(3, format.header))} ${text.trim()}` : "");
    else if (format.blockquote) out.push(text ? `> ${text}` : ">");
    else out.push(lineKind(text) === "text" && !(isDivider(text) && out.at(-1)?.trim().startsWith("|")) ? text : escapeLead(text));
  }
  while (blanks.has(out.length - 1)) out.pop();
  return out.slice(Math.max(0, out.findIndex((line, at) => !blanks.has(at)))).join("\n");
}
