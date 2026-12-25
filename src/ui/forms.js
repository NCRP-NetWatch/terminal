import { button, compose, element, statusLine, submitButton, tableWrap, tag, writeTo } from "./dom.js";
import { createControl, createEntryTable, optionFilter } from "./fields.js";
import { imageDrop } from "./images.js";
import { describe } from "./tips.js";
import { formatCount, plural } from "../rules/format.js";
import { mergeText } from "../rules/merge.js";
import { noteField } from "../rules/watchtower.js";

export const REASON_NOTE = Object.freeze(noteField("Reason", { name: "reason", rows: 3, maxLength: 1000, rich: false, required: true }));

let serial = 0;

function renderRich(field) {
  const control = createControl({ ...field, required: false });
  control.id = `field-${field.name}-${serial += 1}`;
  if (field.document) control.dataset.document = "";
  import("./editor.js").then(({ attachEditor }) => attachEditor(control)).catch(console.error);
  return compose("div", "field field-wide", Object.assign(element("label", "", field.label), { htmlFor: control.id }), control);
}

function renderRows(field) {
  const bodyEl = element("tbody");
  const addButton = button(field.addLabel ?? "Add row");
  const countEl = element("span", "data-label");
  const group = compose("fieldset", "field field-wide", describe(element("legend", "", field.label), "A list pasted into a row fills one row for each line."), tableWrap([...field.columns.map(({ label }) => label), ""], bodyEl), compose("div", "form-actions", countEl, addButton));
  group.dataset.rows = field.name;
  group.dataset.whole = String(Boolean(field.whole));
  group.entries = createEntryTable({ bodyEl, columns: field.columns.map((column) => ({ ...column, required: false })), addButton, countEl, maxRows: field.maxRows ?? 20, initialRows: field.initialRows, reorder: field.reorder, defaults: field.defaults, onRowCreate: field.onRowCreate, onChange: field.onRowsChange });
  group.entries.reset(field.value);
  return group;
}

export function renderField(field) {
  if (field.type === "rows") return renderRows(field);
  if (field.type === "textarea" && field.rich) return renderRich(field);
  if (field.type === "file") return compose("div", "field field-wide", element("span", "", field.label), imageDrop(createControl({ ...field, required: false }, { label: field.label }), field.profile));
  if (field.type === "checkboxes") {
    const group = element("fieldset", "field field-checks");
    group.append(describe(element("legend", "", field.label), field.hint));
    for (const option of field.options) {
      const label = describe(element("label"), option.hint);
      const input = element("input");
      input.type = "checkbox";
      input.name = field.name;
      input.value = option.value;
      input.checked = Boolean(field.value?.includes(option.value));
      label.append(input, ` ${option.label}`);
      group.append(label);
    }
    return group;
  }
  const wide = field.wide ?? field.type === "textarea";
  const control = createControl({ ...field, required: false, className: wide ? undefined : "field-compact" });
  const filter = optionFilter(field, control);
  if (filter) control.setAttribute("aria-label", field.label);
  return compose(filter ? "div" : "label", `field${wide ? " field-wide" : ""}`, filter ? element("span", "", field.label) : field.label, filter, control);
}

export function showField(form, name, shown) {
  const box = form.querySelector(`[name="${name}"]`).closest(".field");
  box.hidden = !shown;
  for (const input of box.querySelectorAll("[name]")) input.disabled = !shown;
}

function readFormValues(form, fields) {
  const values = {};
  for (const field of fields) {
    if (field.type === "checkboxes") {
      values[field.name] = [...form.querySelectorAll(`input[name="${field.name}"]:checked:enabled`)].map((input) => input.value);
    } else if (field.type === "rows") {
      values[field.name] = form.querySelector(`[data-rows="${field.name}"]`).entries.filled().map((row) => row.values);
    } else if (field.type === "file") {
      const files = [...form.elements[field.name].files];
      values[field.name] = field.multiple ? files : files[0] ?? null;
    } else {
      values[field.name] = form.elements[field.name].value.trim();
    }
  }
  return values;
}

export async function attempt(controls, say, pending, failure, call) {
  for (const control of controls) control.disabled = true;
  say(pending);
  try {
    return { result: await call() };
  } catch (error) {
    for (const control of controls) control.disabled = false;
    say([!error.saved && failure, error.message || "Try again."].filter(Boolean).join(" "));
    return null;
  }
}

const MARK_READ = "Mark read";
export function markReadButton(run) {
  const node = Object.assign(tag({ label: MARK_READ, onClick: async () => {
    const say = (text) => { node.textContent = text; };
    if (!await attempt([node], say, "Marking read…", "Could not mark this read.", run)) return;
    node.disabled = false;
    say(MARK_READ);
  } }), { title: "Clear this notice until something changes" });
  return node;
}

const CONFLICT = "40001";
const MERGE_TRIES = 3;

export function revisionForm({ field, base = "", save, ...block }) {
  let current = base;
  return { ...block, fields: [{ ...field, value: base }], run: async (_, form) => {
    const control = form.elements[field.name];
    for (let tries = 1; ; tries += 1) {
      try {
        return await save(control.value.trim(), current);
      } catch (error) {
        if (error.code !== CONFLICT || tries >= MERGE_TRIES) throw error;
        const merged = mergeText(current, control.value, error.details, (theirs, yours) => [`**${error.hint}'s version**`, "", ...theirs, "", "**Your version**", "", ...yours]);
        current = error.details ?? "";
        control.value = merged.text;
        control.dispatchEvent(new Event("reload"));
        if (merged.clashes) throw new Error(`${error.hint} changed ${plural(merged.clashes, "passage")} you also changed. Both versions are now in the editor, marked; keep one of each, then save.`);
      }
    }
  } };
}

export const removalForm = (noun, place, run, note = `Remove this ${noun} from ${place}? A copy stays in the database.`) => ({ submitLabel: `Remove ${noun}`, note, fields: [], run });
export const recordRemoval = (entity, record, noun, { text, write }) => ({
  submitLabel: `Remove ${noun}`,
  note: text("records.remove"),
  fields: [REASON_NOTE],
  run: ({ reason }) => write("record_remove", { p_entity: entity, p_id: record.id, p_reason: reason, p_seen: record.updated_at ?? null })
});

function clearFields(form, names) {
  for (const input of names.flatMap((name) => [...form.querySelectorAll(`[name="${name}"]`)])) {
    if (input.type === "checkbox") input.checked = false;
    else input.value = "";
    input.dispatchEvent(new Event("reload"));
  }
}

export function renderForm(block) {
  const form = element("form", "entry-form");
  const message = statusLine();
  const say = writeTo(message);
  const submit = submitButton(block.submitLabel);
  const another = block.again && Object.assign(submitButton(`${block.submitLabel} and write another`), { className: "" });
  const controls = [submit, another].filter(Boolean);
  const fields = element("div", "field-grid");
  fields.append(...block.fields.map(renderField));
  if (block.note) form.append(element("p", "form-note", block.note));
  form.append(fields, compose("div", "form-submit", ...controls, message));

  form.addEventListener("change", () => block.onChange?.(readFormValues(form, block.fields), form));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const again = Boolean(another) && event.submitter === another;
    const values = readFormValues(form, block.fields);
    const missing = block.fields.find((field) => field.required && !form.elements[field.name]?.disabled && !(Array.isArray(values[field.name]) ? values[field.name].length : values[field.name]));
    if (missing) return say(`${missing.label} is required.`);
    for (const field of block.fields.filter(({ type }) => type === "rows")) {
      const at = values[field.name].findIndex((row) => field.columns.some((column) => column.required && !row[column.name]));
      if (at >= 0) return say(`${field.columns.find((column) => column.required && !values[field.name][at][column.name]).label} is required in row ${at + 1}.`);
    }
    const long = block.fields.find((field) => field.maxLength && !form.elements[field.name]?.disabled && typeof values[field.name] === "string" && values[field.name].length > field.maxLength);
    if (long) return say(`${long.label} is over ${formatCount(long.maxLength)} characters.`);
    const saved = await attempt(controls, say, "Saving…", "Not saved.", async () => {
      try {
        return await block.onSubmit(values, form, again);
      } catch (error) {
        if (error.saved) for (const rows of form.querySelectorAll('[data-rows][data-whole="false"]')) rows.entries.drop(error.saved);
        throw error;
      }
    });
    if (!saved) return;
    const next = again && !saved.result;
    if (next) clearFields(form, block.again);
    say(next ? "Saved. Write the next entry." : saved.result ?? "");
    for (const control of controls) control.disabled = Boolean(saved.result);
  });
  block.onChange?.(readFormValues(form, block.fields), form);
  return form;
}
