import { element } from "../../ui/dom.js";

const INLINE_TOKEN = /(`[^`]+`|\*\*.+?\*\*|\*[^*]+\*)/g;
const HEADING = /^(#{1,6})\s+(.+)$/;
const LIST_ITEM = /^\s*([-*+]\s+|\d+[.)]\s+)(.*)$/;
const RULE = /^(---+|\*\*\*+|___+)$/;
const TABLE_DIVIDER = /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/;

function appendInline(parent, value) {
  let lastIndex = 0;
  for (const match of value.matchAll(INLINE_TOKEN)) {
    const token = match[0];
    const tag = token.startsWith("`") ? "code" : token.startsWith("**") ? "strong" : "em";
    const marker = tag === "strong" ? 2 : 1;
    parent.append(value.slice(lastIndex, match.index), element(tag, "", token.slice(marker, -marker)));
    lastIndex = match.index + token.length;
  }
  parent.append(value.slice(lastIndex));
  return parent;
}

const tableCells = (line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((value) => value.trim());
const listItem = (line) => {
  const match = line.match(LIST_ITEM);
  return match?.[2] ? match : null;
};
const indentOf = (line) => line.match(/^\s*/)[0].replace(/\t/g, "    ").length;
const isOrdered = (item) => /^\d/.test(item[1]);

function renderTable(lines, index) {
  const headers = tableCells(lines[index]);
  const head = element("thead");
  const headerRow = head.appendChild(element("tr"));
  for (const value of headers) {
    const header = appendInline(element("th"), value);
    header.scope = "col";
    headerRow.append(header);
  }

  const body = element("tbody");
  for (index += 2; index < lines.length && lines[index].trim().startsWith("|"); index += 1) {
    const values = tableCells(lines[index]);
    body.appendChild(element("tr")).append(...headers.map((_, cellIndex) => appendInline(element("td"), values[cellIndex] ?? "")));
  }

  const wrapper = element("div", "table-wrap");
  wrapper.appendChild(element("table")).append(head, body);
  return { element: wrapper, nextIndex: index };
}

function renderList(lines, index) {
  const first = listItem(lines[index]);
  const indent = indentOf(lines[index]);
  const ordered = isOrdered(first);
  const list = element(ordered ? "ol" : "ul");
  if (ordered) list.start = Number.parseInt(first[1], 10);
  for (let item; index < lines.length && (item = listItem(lines[index])) && indentOf(lines[index]) >= indent;) {
    if (indentOf(lines[index]) > indent) {
      const nested = renderList(lines, index);
      list.lastElementChild.append(nested.element);
      index = nested.nextIndex;
      continue;
    }
    if (isOrdered(item) !== ordered) break;
    list.append(appendInline(element("li"), item[2]));
    index += 1;
  }
  return { element: list, nextIndex: index };
}

function blockAt(lines, index) {
  const line = lines[index];
  const trimmed = line.trim();
  const heading = trimmed.match(HEADING);
  if (heading) return () => ({ element: appendInline(element(`h${Math.min(6, heading[1].length + 1)}`), heading[2]), nextIndex: index + 1 });
  if (RULE.test(trimmed)) return () => ({ element: element("hr"), nextIndex: index + 1 });
  if (trimmed.startsWith("|") && TABLE_DIVIDER.test(lines[index + 1]?.trim() ?? "")) return () => renderTable(lines, index);
  return listItem(line) ? () => renderList(lines, index) : null;
}

export function renderMarkdown(markdown) {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const output = document.createDocumentFragment();
  let index = 0;

  while (index < lines.length) {
    if (!lines[index].trim()) {
      index += 1;
      continue;
    }

    const render = blockAt(lines, index);
    if (render) {
      const block = render();
      output.append(block.element);
      index = block.nextIndex;
      continue;
    }

    const paragraph = element("p");
    for (; index < lines.length && lines[index].trim() && !blockAt(lines, index); index += 1) {
      if (paragraph.childNodes.length) paragraph.append(" ");
      appendInline(paragraph, lines[index].trim());
    }
    output.append(paragraph);
  }

  return output;
}
