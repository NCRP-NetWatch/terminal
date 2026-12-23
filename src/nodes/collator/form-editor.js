import { OPEN_NODES } from "../../access.js";
import { asOptions, choices } from "../../rules/format.js";
import { choicesFor, fieldTypes, validateTemplate, workflowOf, workflows } from "../../rules/paperwork.js";
import { classificationField } from "../../ui/classification.js";
import { button, compose, element } from "../../ui/dom.js";
import { setOptions } from "../../ui/fields.js";
import { renderForm, showField } from "../../ui/forms.js";

const columns = [
  { label: "Field", fields: [{ name: "key", label: "Key", hidden: true }, { name: "label", label: "Label", placeholder: "Label", maxLength: 100 }, { name: "hint", label: "Instructions", placeholder: "Instructions", maxLength: 240 }] },
  { label: "Input", fields: [{ name: "type", label: "Type", type: "select", options: asOptions(fieldTypes) }, { name: "required", label: "Required", type: "select", options: choices([["yes", "Required"], ["no", "Optional"]]) }, { name: "initial", label: "Default", placeholder: "Default" }] },
  { label: "Choices and conditions", fields: [{ name: "choices", label: "Choices", placeholder: "One | Two | Other" }, { name: "when", label: "Show when", type: "select", options: [] }] },
  { label: "Document wording", name: "output", type: "textarea", rows: 4, placeholder: "Heading and {value}" }
];

export function editTemplate({ dialog, access, template, save, preview }) {
  const values = template ?? {};
  const classification = classificationField(access, "papers", values.classification);
  const used = new Set(values.fields?.map((f) => f.key));
  let serial = 0;
  const conditions = (rows) => {
    const available = [{ value: "", label: "Always show" }];
    for (const { inputs, values: field } of rows) {
      if (!field.key) {
        do { field.key = "field_" + ++serial; } while (used.has(field.key));
        inputs.key.value = field.key;
        used.add(field.key);
      }
      const condition = inputs.when;
      const current = condition.dataset.ready ? condition.value : values.fields?.find((f) => f.key === field.key)?.when || "";
      condition.dataset.ready = "true";
      const missing = current && !available.some((o) => o.value === current);
      setOptions(condition, missing ? [...available, { value: current, label: "Choose a new condition" }] : available);
      condition.value = current;
      inputs.choices.hidden = field.type !== "choice";
      inputs.initial.placeholder = field.type === "date" ? "today or YYYY-MM-DD" : "Default";
      if (field.type === "choice") for (const option of choicesFor(field)) {
        available.push({ value: field.key + "=" + option, label: (field.label || "Choice") + " — " + option });
      }
    }
  };
  const fields = [
    { name: "title", label: "Title", required: true, value: values.title, maxLength: 100, wide: true },
    { name: "workflow", label: "Use in", type: "select", options: workflows, value: values.workflow },
    { name: "node", label: "Workspace", type: "select", value: values.node, options: [...OPEN_NODES.map(({ id, title }) => ({ value: id, label: title })), { value: "collator", label: "COLLATOR" }] },
    { name: "state", label: "Availability", type: "select", value: values.state ?? "disabled", options: asOptions(["enabled", "disabled", "archived"]) },
    { ...classification, label: "Default classification" },
    { name: "shared", label: "The agent concerned", type: "select", value: values.shared ? "yes" : "", options: [{ value: "", label: "Reads it once COMMAND or ACADEMY releases it" }, { value: "yes", label: "Reads it as soon as it is filed" }] },
    { name: "fields", label: "Fields in document order", type: "rows", reorder: true, columns, onRowsChange: conditions, value: values.fields, addLabel: "Add field" }
  ];
  let previousClass = classification.value ?? "";
  const sample = element("div", "stack");
  const form = renderForm({
    fields, submitLabel: "Save form",
    note: "Separate choices with |. A later field may depend on an earlier choice. In the document wording, {value} marks the place of the answer. Where the wording is blank, the label serves as the heading.",
    onChange: ({ workflow }, form) => {
      const { node: fixed, internal, releasable } = workflowOf(workflow);
      showField(form, "shared", Boolean(releasable));
      form.elements.node.disabled = Boolean(fixed);
      if (fixed) form.elements.node.value = fixed;
      const mark = form.elements.classification;
      if (!mark.disabled) previousClass = mark.value;
      mark.value = internal ? "internal" : previousClass;
      mark.disabled = Boolean(internal);
      sample.replaceChildren();
    },
    onSubmit: async (values) => {
      for (const field of values.fields) if (field.type !== "choice") delete field.choices;
      const issue = validateTemplate(values.fields);
      if (issue) throw new Error(issue);
      const definition = { ...values, classification: values.classification || null, shared: values.shared === "yes" || Boolean(workflowOf(values.workflow).shared) };
      if (form.dataset.preview) {
        sample.replaceChildren(preview(definition));
        sample.scrollIntoView({ block: "nearest" });
        return;
      }
      return save(definition);
    }
  });
  form.addEventListener("input", () => sample.replaceChildren());
  const test = button("Preview form", () => {
    form.dataset.preview = "yes";
    form.requestSubmit();
    delete form.dataset.preview;
  });
  form.querySelector(".form-submit").prepend(test);
  dialog.open({ kicker: "COLLATOR // FORM ADMINISTRATION", title: template?.title ?? "New form", blocks: [{ type: "content", content: compose("div", "stack template-editor", form, sample) }] });
}
