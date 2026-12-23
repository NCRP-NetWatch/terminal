import { button, compose, element, statusLine, submitButton, tableWrap, writeTo } from "./dom.js";
import { createControl, createEntryTable } from "./fields.js";
import { imageDrop } from "./images.js";
import { describe } from "./tips.js";
import { formatCount, plural } from "../rules/format.js";
import { mergeText } from "../rules/merge.js";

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
  const group = compose("fieldset", "field field-wide", element("legend", "", field.label), tableWrap([...field.columns.map(({ label }) => label), ""], bodyEl), compose("div", "form-actions", countEl, addButton));
  group.dataset.rows = field.name;
  group.entries = createEntryTable({ bodyEl, columns: field.columns, addButton, countEl, maxRows: field.maxRows ?? 20, initialRows: field.initialRows ?? 1, removable: true, reorder: field.reorder, onChange: field.onRowsChange });
  group.entries.reset(field.value);
  return group;
}

function renderField(field) {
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
  if (field.searchable && field.options.length > 10) {
    const select = createControl({ ...field, required: false }, { label: field.label });
    const filter = createControl({ name: "", type: "search", placeholder: "Filter choices…" }, { label: "Filter " + field.label });
    filter.addEventListener("input", () => {
      const query = filter.value.trim().toLowerCase();
      for (const option of select.options) option.hidden = Boolean(option.value && !option.selected && !option.text.toLowerCase().includes(query));
    });
    return compose("div", "field" + (wide ? " field-wide" : ""), element("span", "", field.label), filter, select);
  }
  const label = element("label", `field${wide ? " field-wide" : ""}`, field.label);
  label.append(createControl({ ...field, required: false, className: wide ? undefined : "field-compact" }));
  return label;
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
      values[field.name] = form.querySelector(`[data-rows="${field.name}"]`).entries.rows().map((row) => row.values).filter((row) => Object.values(row).some(Boolean));
    } else if (field.type === "file") {
      values[field.name] = form.elements[field.name].files[0] ?? null;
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
    say(`${failure} ${error.message || "Try again."}`);
    return null;
  }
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

export function renderForm(block) {
  const form = element("form", "entry-form");
  const message = statusLine();
  const say = writeTo(message);
  const submit = submitButton(block.submitLabel);
  const fields = element("div", "field-grid");
  fields.append(...block.fields.map(renderField));
  if (block.note) form.append(element("p", "form-note", block.note));
  form.append(fields, compose("div", "form-submit", submit, message));

  form.addEventListener("change", () => block.onChange?.(readFormValues(form, block.fields), form));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const values = readFormValues(form, block.fields);
    const missing = block.fields.find((field) => field.required && !form.elements[field.name]?.disabled && !(Array.isArray(values[field.name]) ? values[field.name].length : values[field.name]));
    if (missing) return say(`${missing.label} is required.`);
    const long = block.fields.find((field) => field.maxLength && !form.elements[field.name]?.disabled && typeof values[field.name] === "string" && values[field.name].length > field.maxLength);
    if (long) return say(`${long.label} is over ${formatCount(long.maxLength)} characters.`);
    const saved = await attempt([submit], say, "Saving…", "Not saved.", () => block.onSubmit(values, form));
    if (!saved) return;
    say(saved.result ?? "");
    submit.disabled = Boolean(saved.result);
  });
  block.onChange?.(readFormValues(form, block.fields), form);
  return form;
}
