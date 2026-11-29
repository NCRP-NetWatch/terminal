import { getWorldDatePresentation } from "./dates.js";

export const NOTE_KINDS = Object.freeze({
  NOTE: "NOTE",
  TRACE: "TRACE",
  EDIT: "EDIT",
  CASE_OPENED: "CASE_OPENED",
  CASE_CLOSED: "CASE_CLOSED",
  FINDING: "FINDING",
  EVIDENCE: "EVIDENCE",
  PURSUIT: "PURSUIT",
  ASSOCIATE: "ASSOCIATE",
  SANCTION: "SANCTION"
});

export const CASE_KINDS = new Set([
  NOTE_KINDS.CASE_OPENED,
  NOTE_KINDS.CASE_CLOSED,
  NOTE_KINDS.FINDING,
  NOTE_KINDS.EVIDENCE,
  NOTE_KINDS.PURSUIT,
  NOTE_KINDS.ASSOCIATE,
  NOTE_KINDS.SANCTION
]);

const TRACE_PREFIX = /^Trace recorded \(\+\d+\)/i;
const BARE_TRACE = /^Trace recorded \(\+\d+\)\.?$/i;

function inferKind(text) {
  return TRACE_PREFIX.test(text) ? NOTE_KINDS.TRACE : NOTE_KINDS.NOTE;
}

export function normalizeNotes(value) {
  const raw = Array.isArray(value) ? value : value ? [value] : [];
  return raw
    .map((note) => {
      const isObject = typeof note === "object" && note !== null;
      const text = String(isObject ? note.text ?? "" : note).trim();
      return {
        kind: isObject && NOTE_KINDS[note.kind] ? note.kind : inferKind(text),
        text,
        author: isObject ? note.author ?? "" : "",
        addedAt: isObject ? note.addedAt ?? "" : "",
        details: isObject && note.details && typeof note.details === "object" ? note.details : {}
      };
    })
    .filter((note) => note.text);
}

export function isLogNote(note) {
  return note.kind === NOTE_KINDS.EDIT || (note.kind === NOTE_KINDS.TRACE && BARE_TRACE.test(note.text));
}

export function getVisibleNotes(notes) {
  const standard = notes.filter((note) => !CASE_KINDS.has(note.kind));
  const content = standard.filter((note) => !isLogNote(note));
  return content.length ? content : standard;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderNote(note) {
  const item = element("li");
  if (note.tone) item.dataset.tone = note.tone;
  const date = note.addedAt ? getWorldDatePresentation(note.addedAt) : null;
  if (note.title || note.addedAt) {
    const head = element("div", "note-head");
    head.append(element("strong", "note-title", note.title ?? ""));
    if (note.addedAt) {
      const time = element("time", "note-date", date?.label ?? note.addedAt);
      time.dateTime = date?.iso ?? note.addedAt;
      head.append(time);
    }
    item.append(head);
  }
  item.append(element("p", "note-text", note.text || ""));
  const details = [note.author, note.meta].filter(Boolean).join(" · ");
  if (details) item.append(element("span", "note-meta", details));
  return item;
}

function renderField(field) {
  if (field.type === "display") {
    const wrapper = element("div", "notes-field notes-field-display");
    wrapper.append(element("span", "notes-field-label", field.label), element("output", "", field.value ?? "—"));
    return wrapper;
  }
  if (field.type === "checkboxes") {
    const group = element("fieldset", "notes-field notes-checkboxes");
    group.append(element("legend", "", field.label));
    for (const option of field.options) {
      const label = element("label");
      const input = element("input");
      input.type = "checkbox";
      input.name = field.name;
      input.value = option.value;
      input.checked = Boolean(field.value?.includes(option.value));
      label.append(input, document.createTextNode(` ${option.label}`));
      group.append(label);
    }
    return group;
  }
  const label = element("label", `notes-field${field.type === "textarea" ? " notes-field-wide" : ""}`, field.label);
  let input;
  if (field.type === "select") {
    input = element("select", "db-sort");
    for (const option of field.options) {
      const optionEl = element("option", "", option.label);
      optionEl.value = option.value;
      optionEl.selected = option.value === field.value;
      input.append(optionEl);
    }
  } else if (field.type === "textarea") {
    input = element("textarea");
    input.rows = field.rows ?? 3;
  } else {
    input = element("input", "db-sort");
    input.type = field.type ?? "text";
    if (field.min !== undefined) input.min = field.min;
    if (field.max !== undefined) input.max = field.max;
    if (field.list) input.setAttribute("list", field.list);
  }
  input.name = field.name;
  input.autocomplete = "off";
  if (field.type !== "select") input.value = field.value ?? "";
  if (field.maxLength) input.maxLength = field.maxLength;
  if (field.placeholder) input.placeholder = field.placeholder;
  label.append(input);
  return label;
}

function readFormValues(form, fields) {
  const values = {};
  for (const field of fields) {
    if (field.type === "display") continue;
    if (field.type === "checkboxes") {
      values[field.name] = [...form.querySelectorAll(`input[name="${field.name}"]:checked`)].map((input) => input.value);
    } else {
      values[field.name] = form.elements[field.name].value.trim();
    }
  }
  return values;
}

function renderForm(block) {
  const form = element("form", "notes-form");
  const message = element("p", "trace-recorder-message");
  message.setAttribute("role", "status");
  message.setAttribute("aria-live", "polite");
  const submit = element("button", "trace-submit", block.submitLabel ?? "Save");
  submit.type = "submit";
  const fields = element("div", "notes-fields");
  fields.append(...block.fields.map(renderField));
  if (block.note) form.append(element("p", "notes-form-note", block.note));
  form.append(fields, submit, message);

  form.addEventListener("change", () => block.onChange?.(readFormValues(form, block.fields), form));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = readFormValues(form, block.fields);
    const missing = block.fields.find((field) => field.required && !(Array.isArray(values[field.name]) ? values[field.name].length : values[field.name]));
    if (missing) {
      message.textContent = `${missing.label} is required.`;
      return;
    }
    submit.disabled = true;
    message.textContent = block.pendingText ?? "Saving…";
    try {
      await block.onSubmit(values);
    } catch (error) {
      message.textContent = `Not saved. ${error.message ?? "Try again."}`;
      submit.disabled = false;
    }
  });
  block.onChange?.(readFormValues(form, block.fields), form);
  return form;
}

const BLOCK_RENDERERS = {
  notes(block) {
    const list = element("ol", "notes-list");
    const items = (block.notes ?? []).map(renderNote);
    if (!items.length) items.push(element("li", "", block.emptyText ?? "No notes recorded."));
    list.replaceChildren(...items);
    return list;
  },
  facts(block) {
    const list = element("dl", "notes-facts");
    for (const item of block.items) {
      const row = element("div", `notes-fact${item.wide ? " notes-fact-wide" : ""}`);
      if (item.tone) row.dataset.tone = item.tone;
      row.append(element("dt", "", item.label), element("dd", "", item.value ?? "—"));
      list.append(row);
    }
    return list;
  },
  form: renderForm,
  tabs(block, state) {
    const wrapper = element("div", "notes-tabs");
    const tablist = element("div", "notes-tablist");
    tablist.setAttribute("role", "tablist");
    if (block.heading) tablist.setAttribute("aria-label", block.heading);
    const remembered = state.tabs.get(block.id);
    let active = block.tabs.some((tab) => tab.id === remembered) ? remembered : block.tabs[0]?.id;
    const buttons = [];
    const panels = [];

    const select = (id, focus = false) => {
      active = id;
      if (block.id) state.tabs.set(block.id, id);
      block.tabs.forEach((tab, index) => {
        const selected = tab.id === id;
        buttons[index].setAttribute("aria-selected", String(selected));
        buttons[index].tabIndex = selected ? 0 : -1;
        panels[index].hidden = !selected;
        if (selected && focus) buttons[index].focus();
      });
    };

    block.tabs.forEach((tab, index) => {
      const tabId = `notes-tab-${block.id ?? "tabs"}-${tab.id}`;
      const button = element("button", "notes-tab", tab.label);
      button.type = "button";
      button.id = tabId;
      button.setAttribute("role", "tab");
      button.setAttribute("aria-controls", `${tabId}-panel`);
      button.addEventListener("click", () => select(tab.id));
      button.addEventListener("keydown", (event) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        select(block.tabs[(index + step + block.tabs.length) % block.tabs.length].id, true);
      });
      const panel = element("div", "notes-tabpanel");
      panel.id = `${tabId}-panel`;
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", tabId);
      panel.append(BLOCK_RENDERERS[tab.block.type](tab.block, state));
      buttons.push(button);
      panels.push(panel);
    });
    tablist.append(...buttons);
    wrapper.append(tablist, ...panels);
    if (active) select(active);
    return wrapper;
  }
};

const DOSSIER_AREAS = ["aside", "main", "ops"];

function renderHeaderStrip(view) {
  const strip = element("div", "notes-strip");
  if (view.tags?.length) {
    const tags = element("ul", "notes-tags");
    for (const tag of view.tags) {
      const item = element("li", "notes-tag", tag.label);
      if (tag.tone) item.dataset.tone = tag.tone;
      tags.append(item);
    }
    strip.append(tags);
  }
  if (view.stats?.length) {
    const stats = element("dl", "notes-stats");
    for (const stat of view.stats) {
      const item = element("div", "notes-stat");
      const value = element("dd", "", stat.value);
      if (stat.meta) value.append(element("small", "", stat.meta));
      item.append(element("dt", "", stat.label), value);
      stats.append(item);
    }
    strip.append(stats);
  }
  return strip;
}

export function createNotesDialog({ dialogEl, kickerEl, titleEl, bodyEl, closeEl }) {
  const state = { tabs: new Map() };
  let lastView = "";

  function renderBlock(block) {
    const section = element("section", "notes-block");
    section.dataset.type = block.type;
    if (block.tone) section.dataset.tone = block.tone;
    if (block.heading) section.append(element("h3", "notes-block-heading", block.heading));
    section.append(BLOCK_RENDERERS[block.type](block, state));
    return section;
  }

  function open(view) {
    kickerEl.textContent = view.kicker ?? "";
    titleEl.textContent = view.title ?? "";
    const viewKey = `${view.kicker ?? ""}\n${view.title ?? ""}`;
    if (viewKey !== lastView || !dialogEl.open) state.tabs.clear();
    lastView = viewKey;
    const blocks = (view.blocks ?? []).filter(Boolean);
    const dossier = view.layout === "dossier";
    dialogEl.classList.toggle("notes-dialog-dossier", dossier);
    bodyEl.classList.toggle("notes-body-dossier", dossier);
    dialogEl.querySelector(".notes-strip")?.remove();
    if (view.tags?.length || view.stats?.length) bodyEl.before(renderHeaderStrip(view));

    if (dossier) {
      bodyEl.replaceChildren(...DOSSIER_AREAS.map((area) => {
        const region = element("div", `notes-region notes-region-${area}`);
        region.append(...blocks.filter((block) => (block.area ?? "main") === area).map(renderBlock));
        return region;
      }));
    } else {
      bodyEl.replaceChildren(...blocks.map(renderBlock));
    }
    if (!dialogEl.open) dialogEl.showModal();
  }

  function close() {
    if (dialogEl.open) dialogEl.close();
  }

  closeEl.addEventListener("click", close);
  dialogEl.addEventListener("click", (event) => {
    if (event.target === dialogEl) close();
  });

  return { open, close };
}
