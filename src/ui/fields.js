import { button, cell, compose, element } from "./dom.js";
import { normalizeWorldInput } from "../rules/dates.js";
import { foldText, plural } from "../rules/format.js";

const INPUT_PROPS = ["min", "max", "step", "inputMode", "maxLength", "placeholder", "accept", "multiple"];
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
  for (const prop of INPUT_PROPS) if (field[prop] !== undefined) input[prop] = field[prop];
  input.name = field.name;
  input.autocomplete = "off";
  if (field.type !== "select" || options.some((option) => option.value === value)) input.value = value ?? "";
  if (field.type === "date" || field.type === "datetime-local") {
    const correctYear = () => { input.value = normalizeWorldInput(input.value); };
    correctYear();
    input.addEventListener("blur", correctYear);
  }
  if (field.required) input.required = true;
  if (field.hidden) input.hidden = true;
  if (label) input.setAttribute("aria-label", label);
  return input;
}

export function optionFilter(field, select) {
  if (!field.searchable || select.options.length <= 10) return null;
  const filter = createControl({ name: "", type: "search", placeholder: "Filter choices…" }, { label: `Filter ${field.label}` });
  filter.addEventListener("input", () => {
    const query = filter.value.trim().toLowerCase();
    for (const option of select.options) option.hidden = Boolean(option.value && !option.selected && !option.text.toLowerCase().includes(query));
  });
  return filter;
}

const columnFields = (column) => column.fields ?? [column];

function enter(input, value) {
  const option = [...input.options ?? []].find((choice) => [choice.text, choice.value].some((entry) => foldText(entry) === foldText(value)));
  if (input.options && !option) return;
  input.value = option?.value ?? value.trim().slice(0, input.maxLength > 0 ? input.maxLength : undefined);
  for (const type of ["input", "change"]) input.dispatchEvent(new Event(type, { bubbles: true }));
}

export function createEntryTable({
  bodyEl,
  columns,
  addButton,
  countEl,
  maxRows,
  initialRows = 1,
  reorder = false,
  card = "",
  defaults = () => ({}),
  onRowCreate,
  onChange
}) {
  const fields = columns.flatMap(columnFields);
  const rows = [];

  const unit = card ? card.toLowerCase() : "row";
  function updateCount() {
    if (card) rows.forEach((row, i) => { row.numberEl.textContent = `${card} ${String(i + 1).padStart(2, "0")}`; });
    if (reorder) rows.forEach((row, i) => {
      for (const field of fields) row.inputs[field.name].setAttribute("aria-label", `Row ${i + 1} ${field.label}`);
      row.up.disabled = i === 0;
      row.down.disabled = i === rows.length - 1;
    });
    if (countEl) countEl.textContent = Number.isFinite(maxRows) ? `${rows.length} / ${maxRows} ${unit}s` : `${rows.length} ${rows.length === 1 ? unit : `${unit}s`}`;
    addButton.disabled = rows.length >= maxRows;
  }

  function readValues(row) {
    return Object.fromEntries(fields.map((field) => [field.name, row.inputs[field.name].value.trim()]));
  }

  function removeRow(row) {
    rows.splice(rows.indexOf(row), 1);
    row.el.remove();
    if (!rows.length) return addRow();
    updateCount();
    onChange?.(api.rows());
  }

  function addRow(initial = defaults(rows.length ? readValues(rows.at(-1)) : {})) {
    const number = rows.length + 1;

    const row = { el: element(card ? "article" : "tr", card ? "entry-card" : ""), inputs: {} };
    if (card) {
      row.numberEl = element("b", "entry-card-number");
      row.head = compose("header", "entry-card-head", row.numberEl);
      row.el.append(row.head);
    }
    for (const column of columns) {
      const group = columnFields(column);
      const box = card ? element(group.length > 1 ? "div" : "label", `field${column.wide ? " field-wide" : ""}`) : element("td");
      if (card) box.append(element("span", "", column.label));
      for (const field of group) {
        row.inputs[field.name] = createControl(field, { value: initial[field.name], label: `${card || "Row"} ${number} ${field.label}` });
        box.append(...[optionFilter(field, row.inputs[field.name]), row.inputs[field.name]].filter(Boolean));
      }
      row.el.append(box);
    }
    const tools = (card ? (node) => node : cell)(button("Remove", () => {
      removeRow(row);
      bodyEl.dispatchEvent(new Event("change", { bubbles: true }));
    }));
    if (reorder) {
      const move = (offset) => {
        const i = rows.indexOf(row);
        const other = rows[i + offset];
        if (!other) return;
        rows.splice(i, 1);
        rows.splice(i + offset, 0, row);
        if (offset < 0) other.el.before(row.el);
        else other.el.after(row.el);
        updateCount();
        onChange?.(api.rows());
        Object.values(row.inputs).find((input) => !input.hidden)?.focus();
        row.el.dispatchEvent(new Event("change", { bubbles: true }));
      };
      row.up = button("Up", () => move(-1));
      row.down = button("Down", () => move(1));
      tools.prepend(row.up, row.down);
    }
    (row.head ?? row.el).append(tools);
    for (const type of ["input", "change"]) row.el.addEventListener(type, () => onChange?.(api.rows()));
    rows.push(row);
    bodyEl.append(row.el);
    onRowCreate?.(row);
    updateCount();
    onChange?.(api.rows());
  }

  function spread(event) {
    const lines = event.clipboardData.getData("text").split(/\r?\n/).filter((line) => line.trim()).map((line) => line.split("\t"));
    const start = rows.findIndex(({ el }) => el.contains(event.target));
    const open = fields.filter(({ name }) => !rows[start]?.inputs[name].hidden);
    const first = open.findIndex(({ name }) => rows[start]?.inputs[name] === event.target);
    if (first < 0 || event.target.type === "textarea" || (lines.length < 2 && !(lines[0]?.length > 1))) return;
    event.preventDefault();
    const kept = lines.slice(0, maxRows - start);
    kept.forEach((values, index) => {
      if (!rows[start + index]) addRow();
      const { inputs } = rows[start + index];
      values.forEach((value, offset) => { if (open[first + offset]) enter(inputs[open[first + offset].name], value); });
    });
    if (countEl && kept.length < lines.length) countEl.textContent += ` · ${plural(lines.length - kept.length, "pasted line")} left out`;
  }

  function clear() {
    rows.length = 0;
    bodyEl.replaceChildren();
    updateCount();
  }

  const api = {
    clear,
    reset(values = []) {
      clear();
      for (let index = 0; index < Math.max(initialRows, values.length); index += 1) addRow(values[index]);
    },
    ensureRows() {
      if (!rows.length) api.reset();
    },
    rows: () => rows.map((row) => ({ ...row, values: readValues(row) })),
    filled() {
      const blank = Object.fromEntries(fields.map((field) => [field.name, createControl(field).value]));
      return api.rows().filter(({ values }) => fields.some(({ name }) => values[name] !== blank[name]));
    },
    drop(count) {
      const saved = api.filled().slice(0, count).map(({ el }) => el);
      for (const row of rows.filter(({ el }) => saved.includes(el))) removeRow(row);
    },
    setDisabled(disabled) {
      addButton.disabled = disabled || rows.length >= maxRows;
    }
  };

  addButton.addEventListener("click", () => {
    addRow();
    bodyEl.dispatchEvent(new Event("change", { bubbles: true }));
  });
  bodyEl.addEventListener("paste", spread);
  updateCount();
  return api;
}
