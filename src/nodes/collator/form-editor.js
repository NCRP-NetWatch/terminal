import { NODES } from "../../access.js";
import { asOptions, choices } from "../../rules/format.js";
import { destinations, fieldTypes, validateTemplate, workflows } from "../../rules/paperwork.js";
import { classificationField } from "../../ui/classification.js";
import { button, compose, element } from "../../ui/dom.js";
import { renderForm } from "../../ui/forms.js";

const columns = [
  { label: "Field", fields: [{ name: "key", label: "Key", placeholder: "Key", maxLength: 31 }, { name: "label", label: "Label", placeholder: "Label", maxLength: 100 }, { name: "hint", label: "Instructions", placeholder: "Instructions", maxLength: 240 }] },
  { label: "Input", fields: [{ name: "type", label: "Type", type: "select", options: asOptions(fieldTypes) }, { name: "required", label: "Required", type: "select", options: choices([["yes", "Required"], ["no", "Optional"]]) }, { name: "initial", label: "Default", placeholder: "Default" }] },
  { label: "Choices and conditions", fields: [{ name: "choices", label: "Choices", placeholder: "One | Two | Other" }, { name: "when", label: "Show when", placeholder: "key=Other" }] },
  { label: "Document wording", name: "output", type: "textarea", rows: 4, placeholder: "Heading and {value}" }
];

export function editTemplate({ dialog, access, template, save, preview }) {
  const values = template ?? {};
  const classification = classificationField(access, "papers", values.classification);
  const fields = [
    { name: "title", label: "Title", required: true, value: values.title, maxLength: 100, wide: true },
    { name: "workflow", label: "Use in", type: "select", options: workflows, value: values.workflow },
    { name: "node", label: "Workspace", type: "select", value: values.node, options: NODES.map(({ id, title }) => ({ value: id, label: title })) },
    { name: "state", label: "Availability", type: "select", value: values.state ?? "disabled", options: asOptions(["enabled", "disabled", "archived"]) },
    { ...classification, label: "Default classification" },
    { name: "fields", label: "Fields in document order", type: "rows", reorder: true, columns, value: values.fields, addLabel: "Add field" }
  ];
  const sample = element("div", "stack");
  const form = renderForm({
    fields, submitLabel: "Save form",
    note: "Use a short key for each field. Separate choices with |. To show a field only for one answer, enter key=choice. Use today for the current date. Leave wording blank to use the field label, or include {value} in a sentence.",
    onChange: ({ workflow }, form) => {
      const fixed = destinations[workflow];
      form.elements.node.disabled = Boolean(fixed);
      if (fixed) form.elements.node.value = fixed;
      const restricted = ["intake", "review", "decision"].includes(workflow);
      form.elements.classification.disabled = restricted;
      if (restricted) form.elements.classification.value = "command";
      sample.replaceChildren();
    },
    onSubmit: async (values) => {
      const issue = validateTemplate(values.fields);
      if (issue) throw new Error(issue);
      const definition = { ...values, classification: values.classification || null };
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
