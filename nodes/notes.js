import { getWorldDatePresentation } from "./dates.js";

/** Every entry kind stored in a Watchtower notes log. Case kinds only appear in case files. */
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

/** Normalizes any stored note value (jsonb array, single object, legacy string) into note objects. */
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

/** System log entries: bare trace counters and record edits. */
export function isLogNote(note) {
  return note.kind === NOTE_KINDS.EDIT || (note.kind === NOTE_KINDS.TRACE && BARE_TRACE.test(note.text));
}

/** The standard notes view: no case entries; written notes first, the log only when nothing else exists. */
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
  if (note.title) item.append(element("strong", "", note.title), document.createElement("br"));
  item.append(document.createTextNode(note.text || ""));
  const date = note.addedAt ? getWorldDatePresentation(note.addedAt) : null;
  const details = [note.author, note.meta].filter(Boolean).join(" · ");
  if (note.addedAt || details) {
    const meta = element("span", "note-meta");
    if (note.addedAt) {
      const time = element("time", "", date?.label ?? note.addedAt);
      time.dateTime = date?.iso ?? note.addedAt;
      meta.append(time);
    }
    if (details) meta.append(document.createTextNode(`${note.addedAt ? " · " : ""}${details}`));
    item.append(meta);
  }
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
      const row = element("div", "notes-fact");
      if (item.tone) row.dataset.tone = item.tone;
      row.append(element("dt", "", item.label), element("dd", "", item.value ?? "—"));
      list.append(row);
    }
    return list;
  },
  form: renderForm
};

/**
 * One dialog for every notes view in the terminal.
 * open({ kicker, title, blocks }) where each block is
 *   { type: "notes", heading?, notes: [{ title?, text, author?, addedAt?, meta?, tone? }], emptyText? }
 *   { type: "facts", heading?, items: [{ label, value, tone? }] }
 *   { type: "form", heading?, fields: [{ name, label, type?, value?, options?, required? ... }], submitLabel, onSubmit(values) }
 */
export function createNotesDialog({ dialogEl, kickerEl, titleEl, bodyEl, closeEl }) {
  function open(view) {
    kickerEl.textContent = view.kicker ?? "";
    titleEl.textContent = view.title ?? "";
    bodyEl.replaceChildren(...(view.blocks ?? []).filter(Boolean).map((block) => {
      const section = element("section", "notes-block");
      if (block.heading) section.append(element("h3", "notes-block-heading", block.heading));
      section.append(BLOCK_RENDERERS[block.type](block));
      return section;
    }));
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
