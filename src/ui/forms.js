import { button, compose, element, statusLine, submitButton, tableWrap, writeTo } from "./dom.js";
import { createControl, createEntryTable } from "./fields.js";
import { formatCount } from "../rules/format.js";

let serial = 0;

function renderRich(field) {
  const control = createControl({ ...field, required: false });
  control.id = `field-${field.name}-${serial += 1}`;
  import("./editor.js").then(({ attachEditor }) => attachEditor(control)).catch(console.error);
  return compose("div", "field field-wide", Object.assign(element("label", "", field.label), { htmlFor: control.id }), control);
}

function renderRows(field) {
  const bodyEl = element("tbody");
  const addButton = button(field.addLabel ?? "Add row");
  const countEl = element("span", "data-label");
  const group = compose("fieldset", "field field-wide", element("legend", "", field.label), tableWrap([...field.columns.map(({ label }) => label), ""], bodyEl), compose("div", "form-actions", countEl, addButton));
  group.dataset.rows = field.name;
  group.entries = createEntryTable({ bodyEl, columns: field.columns, addButton, countEl, maxRows: field.maxRows ?? 20, initialRows: field.initialRows ?? 1, removable: true });
  group.entries.reset();
  return group;
}

function renderField(field) {
  if (field.type === "rows") return renderRows(field);
  if (field.type === "textarea" && field.rich) return renderRich(field);
  if (field.type === "checkboxes") {
    const group = element("fieldset", "field field-checks");
    group.append(element("legend", "", field.label));
    for (const option of field.options) {
      const label = element("label");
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

export const removalForm = (noun, place, run, note = `Remove this ${noun} from ${place}? A copy stays in the database.`) => ({ submitLabel: `Remove ${noun}`, note, fields: [], run });

export function renderForm(block) {
  const form = element("form", "entry-form");
  const message = statusLine();
  const say = writeTo(message);
  const submit = submitButton(block.submitLabel);
  const fields = element("div", "field-grid");
  fields.append(...block.fields.map(renderField));
  if (block.note) form.append(element("p", "form-note", block.note));
  form.append(fields, submit, message);

  form.addEventListener("change", () => block.onChange?.(readFormValues(form, block.fields), form));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = readFormValues(form, block.fields);
    const missing = block.fields.find((field) => field.required && !form.elements[field.name]?.disabled && !(Array.isArray(values[field.name]) ? values[field.name].length : values[field.name]));
    if (missing) return say(`${missing.label} is required.`);
    const long = block.fields.find((field) => field.maxLength && typeof values[field.name] === "string" && values[field.name].length > field.maxLength);
    if (long) return say(`${long.label} is over ${formatCount(long.maxLength)} characters.`);
    const saved = await attempt([submit], say, "Saving…", "Not saved.", () => block.onSubmit(values));
    if (!saved) return;
    say(saved.result ?? "");
    submit.disabled = Boolean(saved.result);
  });
  block.onChange?.(readFormValues(form, block.fields), form);
  return form;
}
