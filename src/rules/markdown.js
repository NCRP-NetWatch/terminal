import { clipText } from "./format.js";

const FENCE = /^ {0,3}(`{3,})[\w-]*\s*$/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)[ \t]*$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}>[ \t]?(.*)$/;
const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])[ \t]+(.*)$/;
const FAST = /[\\`*_~[<]|:\/\//;
const ESCAPABLE = /[!-/:-@[-`{-~]/;
const SPACE = /\s/u;
const PUNCT = /[\p{P}\p{S}]/u;
const WORD = /[\p{L}\p{N}]/u;
const BARE_URL = /https?:\/\/[^\s<]+/iy;
const AUTOLINK = /<((?:https?:\/\/|mailto:)[^\s<>]+)>/iy;
const DESTINATION = /\(\s*(<[^<>\n]*>|(?:[^\s()\\]|\\.|\((?:[^\s()\\]|\\.)*\))*)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/y;
const SAFE_HREF = /^(?:https?:\/\/[^\s/?#\\@]|mailto:[^\s/])/i;
const MARKS = { "*": [, "italic", "bold"], _: [, "italic", "underline"], "~": [, , "strike"] };

export function safeHref(value) {
  const href = String(value ?? "").trim();
  try {
    return SAFE_HREF.test(href) && new URL(href).protocol ? href : null;
  } catch {
    return null;
  }
}

const trimUrl = (url) => {
  while (/[?!.,:;*_~'"]$/.test(url) || (url.endsWith(")") && url.split("(").length < url.split(")").length)) url = url.slice(0, -1);
  return url;
};

export function bareUrlAt(text, at) {
  if (WORD.test(text[at - 1] ?? "")) return null;
  BARE_URL.lastIndex = at;
  const url = trimUrl(BARE_URL.exec(text)?.[0] ?? "");
  return safeHref(url) && url;
}

const sameMarks = (a = {}, b = {}) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((key) => a[key] === b[key]);
export function mergeRuns(runs) {
  const merged = [];
  for (const { insert, attributes } of runs) {
    if (!insert) continue;
    const last = merged.at(-1);
    if (last && sameMarks(last.attributes, attributes)) last.insert += insert;
    else merged.push(attributes && Object.keys(attributes).length ? { insert, attributes } : { insert });
  }
  return merged;
}
export const sameRuns = (a, b) => a.length === b.length && a.every((run, index) => run.insert === b[index].insert && sameMarks(run.attributes, b[index].attributes));

function delimiter(text, at, length) {
  const [char, before, after] = [text[at], text[at - 1] ?? " ", text[at + length] ?? " "];
  const node = { char, length, count: length, open: !SPACE.test(after), close: !SPACE.test(before), opens: [], closes: [] };
  if (char === "_" && length === 1) {
    const left = node.open && (!PUNCT.test(after) || SPACE.test(before) || PUNCT.test(before));
    const right = node.close && (!PUNCT.test(before) || SPACE.test(after) || PUNCT.test(after));
    Object.assign(node, { open: left && (!right || PUNCT.test(before)), close: right && (!left || PUNCT.test(after)) });
  }
  if (char === "~" && length !== 2) node.open = node.close = false;
  return node;
}

function codeClose(text, from, length) {
  for (let at = text.indexOf("`", from); at >= 0; at = text.indexOf("`", at)) {
    let end = at;
    while (text[end] === "`") end += 1;
    if (end - at === length) return at;
    at = end;
  }
  return -1;
}

const trimCode = (code) => /^ .*[^ ].* $/s.test(code) ? code.slice(1, -1) : code;

function linkAt(text, at) {
  let depth = 0;
  let end = at;
  for (; end < text.length; end += 1) {
    if (text[end] === "\\") end += 1;
    else if (text[end] === "`") {
      let close = end;
      while (text[close] === "`") close += 1;
      const found = codeClose(text, close, close - end);
      if (found >= 0) end = found + close - end - 1;
    } else if (text[end] === "[") depth += 1;
    else if (text[end] === "]" && --depth === 0) break;
  }
  if (text[end] !== "]") return null;
  DESTINATION.lastIndex = end + 1;
  const target = DESTINATION.exec(text);
  if (!target) return null;
  const href = safeHref(target[1].replace(/^<(.*)>$/, "$1").replace(/\\([!-/:-@[-`{-~])/g, "$1"));
  return { node: { runs: inline(text.slice(at + 1, end), false), link: href }, end: DESTINATION.lastIndex };
}

function tokenize(text, links) {
  const nodes = [];
  let plain = "";
  const flush = (node) => {
    if (plain) nodes.push({ text: plain });
    plain = "";
    if (node) nodes.push(node);
  };
  for (let at = 0; at < text.length;) {
    const char = text[at];
    let length = 1;
    while (char === text[at + length] && "`*_~".includes(char)) length += 1;
    if (char === "\\" && ESCAPABLE.test(text[at + 1] ?? "")) {
      plain += text[at + 1];
      at += 2;
      continue;
    }
    if (char === "`") {
      const close = codeClose(text, at + length, length);
      if (close >= 0) {
        flush({ text: trimCode(text.slice(at + length, close)), code: true });
        at = close + length;
      } else {
        plain += text.slice(at, at + length);
        at += length;
      }
      continue;
    }
    if (links && char === "<" && (AUTOLINK.lastIndex = at, AUTOLINK.test(text)) && safeHref(text.slice(at + 1, AUTOLINK.lastIndex - 1))) {
      flush({ text: text.slice(at + 1, AUTOLINK.lastIndex - 1), link: text.slice(at + 1, AUTOLINK.lastIndex - 1) });
      at = AUTOLINK.lastIndex;
      continue;
    }
    const link = links && char === "[" && linkAt(text, at);
    if (link) {
      flush(link.node);
      at = link.end;
      continue;
    }
    const url = links && (char === "h" || char === "H") && bareUrlAt(text, at);
    if (url) {
      flush({ text: url, link: url });
      at += url.length;
      continue;
    }
    if ("*_~".includes(char)) {
      flush(delimiter(text, at, length));
      at += length;
      continue;
    }
    plain += char;
    at += 1;
  }
  flush();
  return nodes;
}

const fits = (opener, closer) => closer.char === "~" ? opener.count === 2 && closer.count === 2 : !((opener.close || closer.open) && (opener.length + closer.length) % 3 === 0 && (opener.length % 3 || closer.length % 3));

function resolve(nodes) {
  const delimiters = nodes.filter((node) => node.char);
  delimiters.forEach((closer, index) => {
    while (closer.close && closer.count > 0) {
      let at = index - 1;
      while (at >= 0 && !(delimiters[at].char === closer.char && delimiters[at].open && delimiters[at].count > 0 && fits(delimiters[at], closer))) at -= 1;
      if (at < 0) return;
      const opener = delimiters[at];
      const use = opener.count >= 2 && closer.count >= 2 ? 2 : 1;
      opener.count -= use;
      closer.count -= use;
      opener.opens.push(MARKS[closer.char][use]);
      closer.closes.push(MARKS[closer.char][use]);
      for (const between of delimiters.slice(at + 1, index)) between.open = between.close = false;
    }
  });
  return nodes;
}

function runsOf(nodes) {
  const active = new Map();
  const runs = [];
  const push = (insert, extra) => {
    const attributes = Object.fromEntries([...active].filter(([, count]) => count > 0).map(([mark]) => [mark, true]));
    runs.push({ insert, attributes: { ...attributes, ...extra } });
  };
  for (const node of nodes) {
    if (node.char) {
      for (const mark of node.closes) active.set(mark, active.get(mark) - 1);
      push(node.char.repeat(node.count));
      for (const mark of node.opens) active.set(mark, (active.get(mark) ?? 0) + 1);
    } else if (node.runs) for (const run of node.runs) push(run.insert, { ...run.attributes, ...(node.link && { link: node.link }) });
    else push(node.text, node.code ? { code: true } : node.link && { link: node.link });
  }
  return mergeRuns(runs);
}

const inline = (text, links) => runsOf(resolve(tokenize(text, links)));
export const parseInline = (text) => FAST.test(text) ? inline(text, true) : text ? [{ insert: text }] : [];

const widthOf = (indent) => indent.replace(/\t/g, "    ").length;
const splitRow =(line) => line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((cell) => cell.trim());
export const isDivider = (line) => Boolean(line?.includes("|")) && splitRow(line).every((cell) => /^:?-+:?$/.test(cell));
const isTable = (lines, at) => lines[at].trim().startsWith("|") && isDivider(lines[at + 1]);
const fenceEnd = (lines, at) => {
  const close = new RegExp(`^ {0,3}\`{${lines[at].match(FENCE)[1].length},}\\s*$`);
  return lines.findIndex((line, index) => index > at && close.test(line));
};

export const lineKind = (line) => FENCE.test(line) ? "fence" : HEADING.test(line) ? "heading" : RULE.test(line) ? "rule" : QUOTE.test(line) ? "quote" : ITEM.test(line) ? "list" : "text";
const startsBlock = (lines, at) => !lines[at].trim() || isTable(lines, at) || (lineKind(lines[at]) === "fence" ? fenceEnd(lines, at) > at : lineKind(lines[at]) !== "text");

function readList(lines, start) {
  const listOf = (item) => ({ ordered: /\d/.test(item[2]), start: /\d/.test(item[2]) ? Number.parseInt(item[2], 10) : 1, items: [] });
  const first = lines[start].match(ITEM);
  const root = listOf(first);
  const levels = [{ indent: widthOf(first[1]), list: root }];
  let at = start;
  for (let next = start; next < lines.length;) {
    while (next < lines.length && !lines[next].trim()) next += 1;
    const item = next < lines.length && !RULE.test(lines[next]) ? lines[next].match(ITEM) : null;
    const indent = item ? widthOf(item[1]) : 0;
    if (!item || (next > start && indent <= levels[0].indent && /\d/.test(item[2]) !== root.ordered)) break;
    while (levels.length > 1 && indent < levels.at(-1).indent) levels.pop();
    let level = levels.at(-1);
    if (indent > level.indent && level.list.items.length) {
      levels.push(level = { indent, list: listOf(item) });
      levels.at(-2).list.items.at(-1).lists.push(level.list);
    } else if (/\d/.test(item[2]) !== level.list.ordered) {
      level.list = listOf(item);
      levels.at(-2).list.items.at(-1).lists.push(level.list);
    }
    level.list.items.push({ runs: parseInline(item[3]), lists: [] });
    at = next += 1;
  }
  return [{ type: "list", ...root }, at];
}

function readBlock(lines, at) {
  const line = lines[at];
  const kind = lineKind(line);
  const fence = kind === "fence" ? fenceEnd(lines, at) : -1;
  if (fence > at) return [{ type: "code", text: lines.slice(at + 1, fence).join("\n") }, fence + 1];
  if (kind === "heading") {
    const [, marks, text] = line.match(HEADING);
    return [{ type: "heading", level: Math.min(3, marks.length), runs: parseInline(text) }, at + 1];
  }
  if (kind === "rule") return [{ type: "rule" }, at + 1];
  if (kind === "quote") {
    let end = at;
    while (end < lines.length && QUOTE.test(lines[end])) end += 1;
    return [{ type: "quote", lines: lines.slice(at, end).map((quoted) => parseInline(quoted.match(QUOTE)[1])) }, end];
  }
  if (isTable(lines, at)) {
    let end = at + 2;
    while (end < lines.length && lines[end].trim().startsWith("|")) end += 1;
    const cells = (row) => splitRow(row).map(parseInline);
    return [{ type: "table", head: cells(line), rows: lines.slice(at + 2, end).map(cells) }, end];
  }
  if (kind === "list") return readList(lines, at);
  let end = at + 1;
  while (end < lines.length && !startsBlock(lines, end)) end += 1;
  return [{ type: "paragraph", lines: lines.slice(at, end).map(parseInline) }, end];
}

export function parseMarkdown(source) {
  const lines = String(source ?? "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  for (let at = 0, gap = 0; at < lines.length;) {
    if (!lines[at].trim()) {
      gap += 1;
      at += 1;
      continue;
    }
    const [block, next] = readBlock(lines, at);
    blocks.push({ ...block, gap: blocks.length ? gap : 0 });
    gap = 0;
    at = next;
  }
  return blocks;
}

const textOf = (runs) => runs.map((run) => run.insert).join("");
const listText = (list, depth = 0) => list.items.flatMap((item, index) => [`${"  ".repeat(depth)}${list.ordered ? `${list.start + index}.` : "-"} ${textOf(item.runs)}`, ...item.lists.flatMap((child) => listText(child, depth + 1))]);
const PLAIN = {
  heading: (block) => [textOf(block.runs)],
  paragraph: (block) => block.lines.map(textOf),
  quote: (block) => block.lines.map(textOf),
  code: (block) => [block.text],
  rule: () => [],
  list: (block) => listText(block),
  table: (block) => [block.head, ...block.rows].map((row) => row.map(textOf).join(" | "))
};

export const DOCUMENT_LIMIT = 100000;
export const ENTRY_LIMIT = 10000;
export const documentField = (name, label, options) => ({ name, label, type: "textarea", rich: true, document: true, maxLength: DOCUMENT_LIMIT, ...options });

export const plainText = (source) => parseMarkdown(source).map((block) => PLAIN[block.type](block).join("\n")).filter(Boolean).join("\n").trim();
export const excerpt = (source, length) => clipText(plainText(source).replace(/\s+/g, " "), length);
