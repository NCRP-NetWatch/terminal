import { element } from "./dom.js";
import { createControl } from "./fields.js";

function renderField(field) {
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
  const input = form.elements[name];
  input.closest("label").hidden = !shown;
  input.disabled = !shown;
}

function readFormValues(form, fields) {
  const values = {};
  for (const field of fields) {
    if (field.type === "checkboxes") {
      values[field.name] = [...form.querySelectorAll(`input[name="${field.name}"]:checked`)].map((input) => input.value);
    } else {
      values[field.name] = form.elements[field.name].value.trim();
    }
  }
  return values;
}

export function renderForm(block) {
  const form = element("form", "entry-form");
  const message = element("p", "status-line");
  message.setAttribute("role", "status");
  message.setAttribute("aria-live", "polite");
  const say = (text) => { message.textContent = text; };
  const submit = element("button", "button-primary", block.submitLabel ?? "Save");
  submit.type = "submit";
  const fields = element("div", "field-grid");
  fields.append(...block.fields.map(renderField));
  if (block.note) form.append(element("p", "form-note", block.note));
  form.append(fields, submit, message);

  form.addEventListener("change", () => block.onChange?.(readFormValues(form, block.fields), form));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = readFormValues(form, block.fields);
    const missing = block.fields.find((field) => field.required && !(Array.isArray(values[field.name]) ? values[field.name].length : values[field.name]));
    if (missing) return say(`${missing.label} is required.`);
    submit.disabled = true;
    say("Saving…");
    try {
      await block.onSubmit(values);
      say("");
    } catch (error) {
      say(`Not saved. ${error.message ?? "Try again."}`);
    } finally {
      submit.disabled = false;
    }
  });
  block.onChange?.(readFormValues(form, block.fields), form);
  return form;
}
