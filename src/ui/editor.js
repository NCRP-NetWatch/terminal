import { deltaToMarkdown, markdownToDelta } from "../rules/delta.js";
import { formatCount, plural } from "../rules/format.js";
import { safeHref } from "../rules/markdown.js";
import { button, compose, element, toned } from "./dom.js";
import { describe } from "./tips.js";

const QUILL = { src: "https://cdn.jsdelivr.net/npm/quill@2.0.3/dist/quill.js", integrity: "sha256-9hV8cqybP1HN6tQmM1aIoCexJAXZ1qTardOKZ2stf/I=" };
const FORMATS = ["bold", "italic", "underline", "strike", "code", "link", "header", "list", "indent", "blockquote", "code-block", "divider", "table"];
const MAX_INDENT = 4;

const TOOLS = {
  bold: { label: "B", name: "Bold", keys: "Ctrl+B", format: "bold", native: true },
  italic: { label: "I", name: "Italic", keys: "Ctrl+I", format: "italic", native: true },
  underline: { label: "U", name: "Underline", keys: "Ctrl+U", format: "underline", native: true },
  strike: { label: "S", name: "Strikethrough", keys: "Ctrl+Shift+X", format: "strike" },
  code: { label: "</>", name: "Inline code", keys: "Ctrl+E", format: "code" },
  link: { label: "Link", name: "Link", keys: "Ctrl+K", run: (bar, range) => bar.openLink(range) },
  h1: { label: "H1", name: "Heading", keys: "Ctrl+Shift+1", format: "header", value: 1 },
  h2: { label: "H2", name: "Subheading", keys: "Ctrl+Shift+2", format: "header", value: 2 },
  h3: { label: "H3", name: "Minor heading", keys: "Ctrl+Shift+3", format: "header", value: 3 },
  bullet: { label: "•", name: "Bulleted list", keys: "Ctrl+Shift+8", format: "list", value: "bullet" },
  ordered: { label: "1.", name: "Numbered list", keys: "Ctrl+Shift+7", format: "list", value: "ordered" },
  outdent: { label: "⇤", name: "Outdent", keys: "Shift+Tab", native: true, inList: true, run: (bar) => bar.indent(-1) },
  indent: { label: "⇥", name: "Indent", keys: "Tab", native: true, inList: true, run: (bar) => bar.indent(1) },
  quote: { label: "❝", name: "Quote", keys: "Ctrl+Shift+9", format: "blockquote" },
  block: { label: "{ }", name: "Code block", format: "code-block" },
  divider: { label: "—", name: "Divider", run: (bar, range) => bar.divider(range) },
  table: { label: "▦", name: "Table", run: (bar) => bar.tables.insertTable(2, 2) },
  rowBelow: { label: "+ Row", name: "Add row", inTable: true, run: (bar) => bar.tables.insertRowBelow() },
  columnRight: { label: "+ Col", name: "Add column", inTable: true, run: (bar) => bar.tables.insertColumnRight() },
  rowDelete: { label: "− Row", name: "Delete row", inTable: true, run: (bar) => bar.tables.deleteRow() },
  columnDelete: { label: "− Col", name: "Delete column", inTable: true, run: (bar) => bar.tables.deleteColumn() },
  tableDelete: { label: "× Table", name: "Delete table", inTable: true, run: (bar) => bar.tables.deleteTable() },
  clear: { label: "Tx", name: "Clear formatting", keys: "Ctrl+\\", run: (bar, range) => bar.clear(range) },
  undo: { label: "↶", name: "Undo", keys: "Ctrl+Z", native: true, run: (bar) => bar.quill.history.undo() },
  redo: { label: "↷", name: "Redo", keys: "Ctrl+Y", native: true, run: (bar) => bar.quill.history.redo() },
  expand: { label: "⤢", name: "Expand editor", run: (bar) => bar.expand() }
};

const TOOLBAR = [
  ["bold", "italic", "underline", "strike", "code", "link"],
  ["h1", "h2", "h3"],
  ["bullet", "ordered", "outdent", "indent", "quote", "block"],
  ["divider", "table", "rowBelow", "columnRight", "rowDelete", "columnDelete", "tableDelete"],
  ["clear", "undo", "redo"],
  ["expand"]
];
const SYNC_DELAY = 150;
const ALLOWED = new Set(FORMATS);
const keyOf = ({ code, key }) => /^Digit\d$/.test(code) ? code.slice(5) : code === "Backslash" ? "\\" : key.length === 1 ? key.toUpperCase() : key;

let Quill;
let loading;

class Markdown {
  constructor(quill, { field }) {
    Object.assign(this, { quill, field });
    quill.clipboard.addMatcher(Node.ELEMENT_NODE, (node, delta) => node.matches("script, style, template, noscript") ? new (Quill.import("delta"))() : this.filter(delta));
    quill.root.addEventListener("paste", (event) => this.paste(event), true);
    quill.root.addEventListener("keydown", (event) => this.save(event));
    quill.on("text-change", () => this.schedule());
    field.form?.addEventListener("submit", () => this.flush(), true);
    field.form?.addEventListener("reset", () => setTimeout(() => this.load()));
    field.addEventListener("reload", () => this.load());
    this.load();
  }

  save(event) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "s" || !this.field.form) return;
    event.preventDefault();
    this.flush();
    this.field.form.requestSubmit();
  }

  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.sync(), SYNC_DELAY);
  }

  flush() {
    if (this.timer) this.sync();
  }

  load() {
    clearTimeout(this.timer);
    this.timer = null;
    this.value = this.field.value;
    this.quill.setContents(markdownToDelta(this.value), "silent");
    this.quill.root.classList.toggle("ql-blank", this.quill.getLength() <= 1);
    this.quill.history?.clear();
    this.quill.emitter.emit("markdown-change", this.value);
  }

  sync() {
    clearTimeout(this.timer);
    this.timer = null;
    this.value = deltaToMarkdown(this.quill.getContents());
    this.quill.emitter.emit("markdown-change", this.value);
    if (this.field.value === this.value) return;
    this.field.value = this.value;
    this.field.dispatchEvent(new Event("input", { bubbles: true }));
  }

  filter(delta) {
    delta.ops = delta.ops.filter(({ insert }) => typeof insert === "string" || ALLOWED.has(Object.keys(insert)[0])).map(({ insert, attributes }) => {
      const kept = Object.fromEntries(Object.entries(attributes ?? {}).filter(([name, value]) => ALLOWED.has(name) && (name !== "link" || safeHref(value))).map(([name, value]) => [name, name === "header" ? Math.min(3, value) : name === "indent" ? Math.min(MAX_INDENT, value) : value]));
      return Object.keys(kept).length ? { insert, attributes: kept } : { insert };
    });
    return delta;
  }

  paste(event) {
    const text = event.clipboardData?.getData("text/plain");
    if (!text || event.clipboardData.types.includes("text/html")) return;
    const range = this.quill.getSelection(true);
    const pasted = markdownToDelta(text);
    const format = this.quill.getFormat(range);
    if (format["code-block"] || format.table || !pasted.ops.some((op) => op.attributes || typeof op.insert !== "string")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const last = pasted.ops.at(-1);
    if (last.insert === "\n" && !last.attributes) pasted.ops.pop();
    const lead = pasted.ops.find(({ insert }) => typeof insert !== "string" || insert.includes("\n"));
    if (this.quill.getLine(range.index)[1] > 0 && (typeof lead?.insert !== "string" || lead.attributes)) pasted.ops.unshift({ insert: "\n" });
    const Delta = Quill.import("delta");
    const insert = this.filter(new Delta(pasted.ops));
    this.quill.updateContents(new Delta().retain(range.index).delete(range.length).concat(insert), "user");
    this.quill.setSelection(range.index + insert.length(), "silent");
    this.quill.scrollSelectionIntoView();
  }
}

class Counter {
  constructor(quill, { container, max }) {
    Object.assign(this, { quill, container, max });
    quill.on("markdown-change", this.update.bind(this));
    this.update();
  }

  update() {
    const used = this.quill.getModule("markdown").value.length;
    const near = this.max && used > this.max * 0.75;
    this.container.textContent = [plural(this.quill.getText().match(/\S+/g)?.length ?? 0, "word"), near && `${formatCount(used)} / ${formatCount(this.max)} characters`].filter(Boolean).join(" · ");
    toned(this.container, near && used > this.max ? "danger" : near && used > this.max * 0.9 ? "warning" : undefined);
  }
}

class Toolbar {
  static linkSerial = 0;

  constructor(quill, { container, label }) {
    Object.assign(this, { quill, container, box: container.parentElement, tables: quill.getModule("table") });
    this.buttons = new Map(TOOLBAR.flat().map((id) => [id, this.button(id)]));
    this.chords = new Map(TOOLBAR.flat().filter((id) => TOOLS[id].keys && !TOOLS[id].native).map((id) => [TOOLS[id].keys, id]));
    this.linkInput = Object.assign(element("input"), { id: `editor-link-${++Toolbar.linkSerial}`, type: "text", inputMode: "url", placeholder: "https://" });
    this.linkInput.setAttribute("aria-label", "Link address");
    this.linkRow = compose("div", "editor-link", this.linkInput, button("Apply", () => this.applyLink()), button("Remove", () => this.applyLink(false)), button("Cancel", () => this.closeLink()));
    this.linkRow.hidden = true;
    this.linkRow.addEventListener("keydown", (event) => this.linkKey(event));
    container.setAttribute("role", "toolbar");
    container.setAttribute("aria-label", label);
    container.append(...TOOLBAR.map((group) => compose("div", "editor-group", ...group.map((id) => this.buttons.get(id)))));
    container.after(this.linkRow);
    container.addEventListener("keydown", (event) => this.rove(event));
    quill.root.addEventListener("keydown", (event) => this.shortcut(event), true);
    quill.on("editor-change", () => this.refresh());
    this.refresh();
  }

  button(id) {
    const tool = TOOLS[id];
    const node = describe(button(tool.label, () => this.run(id), "editor-tool"), tool.keys ? `${tool.name} (${tool.keys})` : tool.name);
    node.dataset.tool = id;
    node.tabIndex = -1;
    node.setAttribute("aria-label", tool.name);
    if (tool.format || id === "expand") node.setAttribute("aria-pressed", "false");
    node.addEventListener("mousedown", (event) => event.preventDefault());
    return node;
  }

  run(id) {
    const tool = TOOLS[id];
    const range = this.quill.getSelection(true);
    if (tool.run) tool.run(this, range);
    else this.quill.format(tool.format, this.active(tool, this.quill.getFormat(range)) ? false : tool.value ?? true, "user");
    this.refresh();
  }

  active(tool, format) {
    return tool.value ? format[tool.format] === tool.value : Boolean(format[tool.format]);
  }

  refresh() {
    const range = this.quill.getSelection();
    const format = range ? this.quill.getFormat(range) : {};
    for (const [id, node] of this.buttons) {
      const tool = TOOLS[id];
      if (tool.format) node.setAttribute("aria-pressed", String(this.active(tool, format)));
      if (tool.inList) node.disabled = !format.list;
      if (tool.inTable) node.hidden = !format.table;
      if (id === "table") node.hidden = Boolean(format.table);
    }
    this.buttons.get("expand").setAttribute("aria-pressed", String(this.box.hasAttribute("data-expanded")));
    if (![...this.buttons.values()].some((node) => node.tabIndex === 0 && !node.hidden && !node.disabled)) this.focusable().forEach((node, index) => { node.tabIndex = index ? -1 : 0; });
  }

  focusable() {
    return [...this.buttons.values()].filter((node) => !node.hidden && !node.disabled);
  }

  rove(event) {
    const nodes = this.focusable();
    const at = nodes.indexOf(event.target);
    const step = { ArrowRight: 1, ArrowLeft: -1, Home: -at, End: nodes.length - 1 - at }[event.key];
    if (at < 0 || step === undefined) return;
    event.preventDefault();
    const next = nodes[(at + step + nodes.length) % nodes.length];
    nodes.forEach((node) => { node.tabIndex = node === next ? 0 : -1; });
    next.focus();
  }

  shortcut(event) {
    const chord = [event.ctrlKey || event.metaKey ? "Ctrl+" : "", event.altKey ? "Alt+" : "", event.shiftKey ? "Shift+" : "", keyOf(event)].join("");
    const id = this.chords.get(chord);
    if (!id) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    this.run(id);
  }

  expand() {
    this.box.toggleAttribute("data-expanded");
    this.quill.focus();
    this.quill.scrollSelectionIntoView();
  }

  indent(step) {
    const format = this.quill.getFormat();
    if (format.list && (format.indent ?? 0) + step <= MAX_INDENT) this.quill.format("indent", step > 0 ? "+1" : "-1", "user");
  }

  divider(range) {
    this.quill.insertEmbed(range.index, "divider", true, "user");
    this.quill.setSelection(range.index + 1, "silent");
  }

  clear(range) {
    const [line, offset] = this.quill.getLine(range.index);
    if (range.length) this.quill.removeFormat(range.index, range.length, "user");
    else if (line) this.quill.removeFormat(range.index - offset, line.length() - 1, "user");
  }

  linkAt(range) {
    const [blot, offset] = this.quill.scroll.descendant(Quill.import("formats/link"), range.index);
    return blot ? { index: range.index - offset, length: blot.length() } : null;
  }

  openLink(range) {
    this.linkRange = this.linkAt(range) ?? range;
    this.linkInput.value = this.quill.getFormat(this.linkRange).link ?? "";
    this.linkInput.setCustomValidity("");
    this.linkRow.hidden = false;
    this.linkInput.focus();
  }

  closeLink() {
    this.linkRow.hidden = true;
    this.linkInput.value = "";
    this.linkInput.setCustomValidity("");
    this.quill.setSelection(this.linkRange ?? this.quill.getSelection(true), "silent");
  }

  applyLink(apply = true) {
    const href = apply && safeHref(this.linkInput.value);
    if (apply && !href) {
      this.linkInput.setCustomValidity("Use an http, https, or mailto link.");
      return this.linkInput.reportValidity();
    }
    const { index, length } = this.linkRange;
    if (length) this.quill.formatText(index, length, "link", href || false, "user");
    else if (href) {
      this.quill.insertText(index, href, { link: href }, "user");
      this.linkRange = { index: index + href.length, length: 0 };
    }
    this.closeLink();
  }

  linkKey(event) {
    if (event.key === "Enter") {
      event.preventDefault();
      this.applyLink();
    } else if (event.key === "Escape") {
      event.preventDefault();
      this.closeLink();
    }
  }
}

const BINDINGS = {
  tab: false,
  indent: false,
  outdent: false,
  "list autofill": { prefix: /^\s*?(\d+\.|-|\*)$/ },
  "list indent": { key: "Tab", format: ["list"], handler(range, context) {
    if (context.collapsed && context.offset !== 0) return true;
    if ((context.format.indent ?? 0) < MAX_INDENT) this.quill.format("indent", "+1", "user");
    return false;
  } },
  "list outdent": { key: "Tab", shiftKey: true, format: ["list"], handler(range, context) {
    if (!context.format.indent || (context.collapsed && context.offset !== 0)) return true;
    this.quill.format("indent", "-1", "user");
    return false;
  } },
  "block autofill": { key: " ", shiftKey: null, collapsed: true, format: { list: false, "code-block": false, blockquote: false, table: false, header: false }, prefix: /^(#{1,3}|>)$/, handler(range, context) {
    const [, offset] = this.quill.getLine(range.index);
    const marker = context.prefix;
    if (offset > marker.length) return true;
    this.quill.deleteText(range.index - marker.length, marker.length, "user");
    this.quill.formatLine(range.index - marker.length, 1, marker === ">" ? "blockquote" : "header", marker === ">" ? true : marker.length, "user");
    return false;
  } }
};

function register(loaded) {
  Quill = loaded;
  const BlockEmbed = Quill.import("blots/block/embed");
  class Divider extends BlockEmbed {
    static blotName = "divider";
    static tagName = "HR";
  }
  Quill.register({ "formats/divider": Divider, "modules/markdown": Markdown, "modules/counter": Counter, "modules/toolbar": Toolbar }, true);
  return Quill;
}

export const loadQuill = () => loading ??= new Promise((resolve, reject) => {
  if (window.Quill) return resolve(window.Quill);
  const script = Object.assign(document.createElement("script"), { src: QUILL.src, integrity: QUILL.integrity, crossOrigin: "anonymous" });
  script.addEventListener("load", () => window.Quill ? resolve(window.Quill) : reject(new Error("Quill did not load.")));
  script.addEventListener("error", () => reject(new Error("Quill did not load.")));
  document.head.append(script);
}).then(register, (error) => {
  loading = null;
  throw error;
});

export async function attachEditor(field) {
  try {
    await loadQuill();
  } catch (error) {
    console.error(error);
    return null;
  }
  if (!field.isConnected || field.closest(".editor")) return null;
  const bar = element("div", "editor-toolbar");
  const host = element("div");
  const meta = element("span", "data-label editor-count");
  const box = compose("div", "editor", bar, host, meta);
  const focused = document.activeElement === field;
  box.style.setProperty("--rows", field.rows);
  box.toggleAttribute("data-expanded", "document" in field.dataset);
  field.before(box);
  box.append(field);
  field.hidden = true;
  const label = field.labels[0]?.textContent ?? field.name;
  const quill = new Quill(host, {
    formats: FORMATS,
    placeholder: field.placeholder,
    modules: {
      keyboard: { bindings: BINDINGS },
      history: { userOnly: true },
      table: true,
      markdown: { field },
      toolbar: { container: bar, label: `${label} formatting` },
      counter: { container: meta, max: Math.max(0, field.maxLength) }
    }
  });
  for (const [name, value] of Object.entries({ role: "textbox", "aria-multiline": "true", "aria-label": label })) quill.root.setAttribute(name, value);
  for (const fieldLabel of field.labels) fieldLabel.addEventListener("click", () => quill.focus());
  if (focused) quill.focus();
  return quill;
}
