import { button, element } from "./dom.js";

const INPUT_PROPS = ["min", "max", "step", "inputMode", "maxLength", "placeholder"];
const resolveOptions = (field) => typeof field.options === "function" ? field.options() : field.options ?? [];

export function setOptions(select, options) {
  const previous = select.value;
  select.replaceChildren(...options.map((option) => new Option(option.label, option.value)));
  if (options.some((option) => option.value === previous)) select.value = previous;
}

export function createControl(field, { value = field.value, label } = {}) {
  let input;
  const options = resolveOptions(field);
  if (field.type === "select") {
    input = element("select", field.className);
    setOptions(input, options);
  } else if (field.type === "textarea") {
    input = element("textarea", field.className);
    input.rows = field.rows ?? 3;
  } else {
    input = element("input", field.className);
    input.type = field.type ?? "text";
    if (field.list) input.setAttribute("list", field.list);
  }
  for (const prop of INPUT_PROPS) {
    if (field[prop] !== undefined) input[prop] = field[prop];
  }
  input.name = field.name;
  input.autocomplete = "off";
  if (field.type !== "select" || options.some((option) => option.value === value)) input.value = value ?? "";
  if (field.required) input.required = true;
  if (field.hidden) input.hidden = true;
  if (label) input.setAttribute("aria-label", label);
  return input;
}

const columnFields = (column) => column.fields ?? [column];

export function createEntryTable({
  bodyEl,
  columns,
  addButton,
  countEl,
  maxRows = Infinity,
  initialRows = 1,
  removable = false,
  defaults = () => ({}),
  onRowCreate,
  onChange,
  onLimit
}) {
  const fields = columns.flatMap(columnFields);
  const rows = [];

  function updateCount() {
    if (countEl) countEl.textContent = `${rows.length} / ${maxRows} rows`;
    if (addButton) addButton.disabled = rows.length >= maxRows;
  }

  function readValues(row) {
    return Object.fromEntries(fields.map((field) => [field.name, row.inputs[field.name].value.trim()]));
  }

  function removeRow(row) {
    if (rows.length <= 1) return;
    rows.splice(rows.indexOf(row), 1);
    row.el.remove();
    updateCount();
    onChange?.(api.rows());
  }

  function addRow(values = {}) {
    if (rows.length >= maxRows) {
      onLimit?.(maxRows);
      return null;
    }
    const number = rows.length + 1;
    const initial = { ...defaults(), ...values };
    const row = { el: element("tr"), inputs: {} };
    for (const column of columns) {
      const td = element("td", column.fields ? column.className : "");
      for (const field of columnFields(column)) {
        row.inputs[field.name] = createControl(field, { value: initial[field.name] ?? field.value, label: `Row ${number} ${field.label}` });
        td.append(row.inputs[field.name]);
      }
      row.el.append(td);
    }
    if (removable) {
      const actionCell = element("td");
      actionCell.append(button("Remove", () => removeRow(row)));
      row.el.append(actionCell);
    }
    row.el.addEventListener("input", () => onChange?.(api.rows()));
    row.el.addEventListener("change", () => onChange?.(api.rows()));
    rows.push(row);
    bodyEl.append(row.el);
    onRowCreate?.(row);
    updateCount();
    onChange?.(api.rows());
    return row;
  }

  function clear() {
    rows.length = 0;
    bodyEl.replaceChildren();
    updateCount();
  }

  const api = {
    addRow,
    clear,
    reset(count = initialRows) {
      clear();
      for (let index = 0; index < count; index += 1) addRow();
    },
    count: () => rows.length,
    rows: () => rows.map((row) => ({ ...row, values: readValues(row) })),
    setDisabled(disabled) {
      if (addButton) addButton.disabled = disabled || rows.length >= maxRows;
    }
  };

  addButton?.addEventListener("click", () => addRow());
  updateCount();
  return api;
}
