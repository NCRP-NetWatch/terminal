import { checkItem, compose, element, listOr, statusLine, submitButton } from "./dom.js";
import { editTabs } from "./dialog.js";
import { attempt, removalForm, renderField } from "./forms.js";
import { fromWorldDateInput, getWorldDateLabel, isOverdue, toWorldDateInput } from "../rules/dates.js";

const isLate = (task) => !task.done && isOverdue(task.due);
const noteOf = (task) => [task.assignee_name, task.due && `${isLate(task) ? "Overdue · due" : "Due"} ${getWorldDateLabel(task.due)}`, task.done && task.done_by && `Done by ${task.done_by}`].filter(Boolean).join(" · ");

export function createChecklist({ dialog, kicker, noun, label, maxLength, people, save }) {
  const drafts = new Map();
  const fields = (task, owner) => [
    { name: "text", label, maxLength, required: true, wide: true, value: task?.text ?? "" },
    ...(people ? [{ name: "assignee", label: "Assigned to", type: "select", options: [{ value: "", label: "Nobody yet" }, ...people(task, owner)], value: task?.assignee ?? "" }] : []),
    { name: "due", label: "Due", type: "date", value: toWorldDateInput(task?.due) }
  ];
  const read = ({ text, assignee, due }) => ({ text, due: fromWorldDateInput(due), ...(people && { assignee: assignee || null }) });

  function edit(task, owner, title) {
    dialog.open({ kicker, title, blocks: [editTabs(`${noun}-item`, label,
      dialog.form({ submitLabel: `Save ${noun}`, fields: fields(task, owner), run: (values) => save({ id: task.id, ...read(values) }, owner) }),
      dialog.form(removalForm(noun, title, () => save({ id: task.id, remove: true }, owner), `Remove this ${noun}? The history keeps it on record.`)))] });
  }

  function addLine(owner) {
    const key = `${noun}-add-${owner?.id ?? "all"}`;
    const spec = fields(undefined, owner);
    const form = Object.assign(element("form", "entry-form"), { id: key, noValidate: true });
    const submit = submitButton(`Add ${noun}`);
    const values = () => Object.fromEntries(spec.map(({ name }) => [name, form.elements[name].value.trim()]));
    form.append(compose("div", "field-grid", ...spec.map((field) => renderField({ ...field, value: drafts.get(key)?.[field.name] ?? field.value })), submit), statusLine());
    const settle = (entered, message) => {
      const line = document.getElementById(key);
      if (!line) return;
      for (const field of spec) line.elements[field.name].value = entered[field.name] ?? field.value;
      line.querySelector(".status-line").textContent = message;
      line.elements.text.focus();
    };
    form.addEventListener("input", () => drafts.set(key, values()));
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (submit.disabled) return;
      const entered = values();
      if (!entered.text) return settle(entered, `${label} is required.`);
      let message = "";
      const saved = await attempt([submit], (text) => { message = text; form.querySelector(".status-line").textContent = text; }, "Saving…", "Not saved.", () => save(read(entered), owner));
      if (saved) drafts.delete(key);
      settle(saved ? {} : entered, saved ? saved.result ?? "" : message);
      submit.disabled = false;
    });
    return form;
  }

  function row(task, { owner, title, say, canTick, canEdit, lead, action, after }) {
    return checkItem({
      id: `${noun}-${task.id}`,
      text: task.text,
      done: task.done,
      disabled: !canTick,
      note: [lead?.(task), noteOf(task)].filter(Boolean).join(" · "),
      tone: isLate(task) ? "danger" : undefined,
      onToggle: (done) => save({ id: task.id, done }, owner).then((notice) => { after?.(); if (notice) say(notice); }, (error) => {
        say(`Could not save the ${noun}. ${error.message || "Try again."}`);
        throw error;
      }),
      action: action?.(task) || (canEdit && ["Edit", () => edit(task, owner, title)])
    });
  }

  return {
    draw: (tasks, { emptyText, canAdd, ...options }) => [
      listOr(tasks, (rows) => compose("div", "field-checks objective-list", ...rows.map((task) => row(task, options))), emptyText),
      ...(canAdd ? [addLine(options.owner)] : [])
    ],
    reset: () => drafts.clear()
  };
}
