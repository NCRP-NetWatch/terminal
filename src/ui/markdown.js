import { button, blockHeading, cell, compose, element, readout, tableWrap } from "./dom.js";
import { rail } from "./rails.js";
import { parseMarkdown, safeHref } from "../rules/markdown.js";

const WRAPS = [["code", "code"], ["italic", "em"], ["bold", "strong"], ["strike", "s"], ["underline", "u"]];

function inline(runs, parent = document.createDocumentFragment()) {
  let anchor = null;
  for (const { insert, attributes = {} } of runs) {
    const node = WRAPS.reduce((child, [mark, tag]) => attributes[mark] ? compose(tag, "", child) : child, document.createTextNode(insert));
    const href = attributes.link && safeHref(attributes.link);
    if (!href) anchor = null;
    else if (anchor?.getAttribute("href") !== href) parent.append(anchor = Object.assign(element("a"), { href, target: "_blank", rel: "noopener noreferrer nofollow" }));
    (anchor ?? parent).append(node);
  }
  return parent;
}

const lines = (rows, parent) => {
  rows.forEach((runs, index) => parent.append(...(index ? [element("br")] : []), inline(runs)));
  return parent;
};
const groups = (rows) => rows.reduce((all, runs) => (runs.length ? all.at(-1).push(runs) : all.at(-1).length && all.push([]), all), [[]]).filter((group) => group.length);
const pad = (row, width) => Array.from({ length: width }, (_, index) => row[index] ?? []);

function list({ ordered, start, items }) {
  const node = element(ordered ? "ol" : "ul");
  if (ordered && start !== 1) node.start = start;
  node.append(...items.map((item) => compose("li", "", inline(item.runs), ...item.lists.map(list))));
  return node;
}

function table({ head, rows }) {
  const width = Math.max(head.length, ...rows.map((row) => row.length));
  return tableWrap(pad(head, width).map((runs) => inline(runs)), compose("tbody", "", ...rows.map((row) => compose("tr", "", ...pad(row, width).map((runs) => cell(inline(runs)))))));
}

function heading(block, level) {
  const node = inline(block.runs, element(`h${Math.min(6, level + block.level - 1)}`));
  node.dataset.level = block.level;
  return node;
}

const BLOCKS = {
  heading,
  paragraph: (block) => lines(block.lines, element("p")),
  quote: (block) => compose("blockquote", "", ...groups(block.lines).map((rows) => lines(rows, element("p")))),
  code: (block) => compose("pre", "", element("code", "", block.text)),
  rule: () => element("hr"),
  list,
  table
};

export function renderMarkdown(source, level = 2) {
  const output = document.createDocumentFragment();
  for (const block of parseMarkdown(source)) output.append(BLOCKS[block.type](block, level));
  return output;
}

export const prose = (source, className = "", level = 5) => compose("div", `prose ${className}`.trim(), renderMarkdown(source, level));
export const passage = (label, text, ...actions) => [blockHeading(label, ...actions), prose(text, "brief")];

export function documentPage(source, label, empty = "", framed = true) {
  const page = compose("article", `${framed ? "document-page " : ""}prose document`, source?.trim() ? renderMarkdown(source, 5) : element("p", "document-empty", empty));
  page.setAttribute("aria-label", label);
  return page;
}

export function verifiedDownload(label, run) {
  const control = button(label, async () => {
    control.disabled = true;
    control.textContent = "Checking access…";
    try {
      await run();
      control.textContent = label;
    } catch (error) {
      control.textContent = "Download unavailable · Retry";
      control.title = error.message;
    } finally {
      control.disabled = false;
    }
  }, "document-download");
  control.dataset.icon = "download";
  return control;
}

export function markdownDownload(read, name) {
  return verifiedDownload("Download document", async () => {
    const source = await read();
    const url = URL.createObjectURL(new Blob([source], { type: "text/markdown;charset=utf-8" }));
    Object.assign(element("a"), { download: name + ".md", href: url }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

export const documentBlock = ({ label, title = label, text, empty, stamp, actions = [], framed }) => compose("section", "document-block", blockHeading(label, ...actions), documentPage(text, title, empty, framed), stamp && element("p", "data-label document-stamp", stamp));
export const documentSheet = ({ key, label, facts, more = [], main, side = [] }) => compose("div", "document-sheet",
  compose("div", "stack document-main", ...main),
  rail({ key, label: label.toLowerCase(), side: "right" }, "stack document-facts", blockHeading(label), readout(facts, "readout readout-stack"), ...more),
  side.some(Boolean) && compose("div", "stack document-side", ...side)
);
