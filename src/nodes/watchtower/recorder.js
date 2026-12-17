import { button, compose, element, part, statusLine, submitButton, tableWrap, toned, writeTo } from "../../ui/dom.js";
import { createEntryTable, setOptions } from "../../ui/fields.js";
import { NONE, foldText, plural } from "../../rules/format.js";
import { ACCESS_POINT, MAX_TRACE_BATCH, TARGET_FIELDS, VALUE_FIELDS, noteField } from "../../rules/watchtower.js";
import { codexOptions } from "../../rules/codex.js";
import { underInvestigation } from "../../rules/cases.js";

const DETAIL_FIELDS = ["affiliation", "status"];

function buildColumns(options) {
  return [
    TARGET_FIELDS.name,
    TARGET_FIELDS.affiliation,
    { ...TARGET_FIELDS.status, options: options.status },
    ...(options.relay ? [{ name: "relay", label: "Relay flagged at", type: "select", options: options.relay }] : []),
    { label: "Sanction", fields: [{ name: "sanction", label: "Sanction", type: "select", options: options.sanction }, ...VALUE_FIELDS.map((name) => ({ name, label: name, type: "number", inputMode: "numeric", step: 1, hidden: true }))] },
    noteField("Notes / Reason", { name: "note", rows: 1 })
  ];
}

function describeResults(results) {
  const sanctions = results.filter((result) => result.sanction).length;
  const created = results.filter((result) => result.created).length;
  const lines = [
    `${plural(results.length, "trace")}${sanctions ? ` and ${plural(sanctions, "sanction")}` : ""} recorded${created ? ` · ${plural(created, "new target")} filed` : ""}.`
  ];
  for (const result of results) {
    if (result.statusResult === "kept") lines.push(`Row ${result.row} (${result.name}): status stays ${result.status}; ${result.requestedStatus} needs the rank that set it or higher.`);
    if (result.statusResult === "agreement") lines.push(`Row ${result.row} (${result.name}): status is ${result.status}; set ${result.requestedStatus} from the target file with its protective agreement (SOP F.2).`);
    if (result.affiliationResult === "kept") lines.push(`Row ${result.row} (${result.name}): affiliation stays ${result.affiliation}; a WATCHTOWER flag holder can change it from the target file.`);
  }
  return lines;
}

export function createTraceRecorder({ rootEl, intro, submitLabel, method = null, initialRows = 10, text, findRecord, getStatuses, getCodes, getCharges, getCodex, canLookup, renderStatusKey, followUp = () => [], onSubmitTraceBatch }) {
  const options = {
    status: () => [{ value: "", label: "—" }, ...getStatuses().options().filter(({ value }) => !getStatuses().get(value).requires_agreement)],
    sanction: () => [NONE, ...getCharges().options(method ?? ACCESS_POINT)],
    ...(method && { relay: () => codexOptions(getCodex(), "relay") })
  };
  const columns = buildColumns(options);
  const bodyEl = element("tbody");
  const countEl = element("span", "data-label");
  const addButton = button("Add row");
  const submitBatchBtn = submitButton(submitLabel);
  const messageEl = statusLine();
  const keyEl = element("dl", "key-list");
  const recorderFormEl = compose("form", "panel", tableWrap(columns.map(({ label }) => label), bodyEl), compose("div", "form-actions", countEl, compose("div", "button-row", button("Clear rows", () => table.reset()), addButton, submitBatchBtn)), messageEl);
  const say = writeTo(messageEl);
  countEl.setAttribute("aria-live", "polite");
  rootEl.append(compose("div", "split-layout", recorderFormEl, compose("aside", "panel", element("h3", "block-heading", "STATUS KEY"), keyEl)));

  function describeTarget(name, chosenStatus) {
    if (!name || !canLookup()) return { text: "" };
    const statuses = getStatuses();
    const record = findRecord(name);
    if (!record) {
      const status = statuses.get(chosenStatus || statuses.defaultCode);
      return { text: `New target · filed as ${status?.code ?? "default status"}`, tone: status?.tone };
    }
    const status = statuses.get(record.status);
    return {
      text: [
        record.wanted && `MOST WANTED · ${getCodes().label("wanted_priority", record.wanted) ?? record.wanted}`,
        record.status,
        record.role && `${record.roleLabel}, ${record.affiliation}`,
        plural(record.traces, "prior trace"),
        ...underInvestigation(record.openCases),
        status?.notice
      ].filter(Boolean).join(" · "),
      tone: record.wanted ? "danger" : status?.tone
    };
  }

  function refreshRows(rows = table.rows()) {
    const firstRows = new Map();
    rows.forEach(({ inputs, values, contextEl }, index) => {
      const charge = getCharges().get(inputs.sanction.value);
      for (const name of VALUE_FIELDS) {
        const chosen = charge?.value_key === name;
        Object.assign(inputs[name], { hidden: !chosen, disabled: !chosen, required: chosen });
        if (chosen) Object.assign(inputs[name], { min: charge.value_min, max: charge.value_max, placeholder: charge.field.placeholder, title: charge.field.label });
        if (chosen) inputs[name].setAttribute("aria-label", `Row ${index + 1} ${charge.field.label}`);
      }
      if (inputs.relay) inputs.relay.required = Boolean(values.name);

      const key = foldText(values.name);
      const repeat = key && firstRows.has(key) ? `Same target as row ${firstRows.get(key)}` : "";
      if (key && !firstRows.has(key)) firstRows.set(key, index + 1);
      const context = describeTarget(values.name, values.status);
      contextEl.textContent = [repeat, context.text].filter(Boolean).join(" · ");
      toned(contextEl, context.tone);
    });
  }

  function attachAutofill(row) {
    let autoFilled = {};
    const fill = () => {
      const target = findRecord(row.inputs.name.value);
      const next = {};
      for (const field of DETAIL_FIELDS) {
        const input = row.inputs[field];
        const wasAutoFilled = input.value === autoFilled[field];
        if (target && (!input.value.trim() || wasAutoFilled)) {
          input.value = target[field] ?? "";
          next[field] = input.value;
        } else if (!target && wasAutoFilled) {
          input.value = "";
        }
      }
      autoFilled = next;
    };
    row.inputs.name.addEventListener("input", fill);
    row.inputs.name.addEventListener("change", fill);
  }

  const table = createEntryTable({
    bodyEl,
    columns,
    addButton,
    countEl,
    maxRows: MAX_TRACE_BATCH,
    initialRows,
    onRowCreate(row) {
      row.contextEl = element("small", "data-label");
      row.contextEl.setAttribute("aria-live", "polite");
      row.inputs.name.after(row.contextEl);
      attachAutofill(row);
      say("");
    },
    onChange: refreshRows
  });

  function collectEntries() {
    const rows = table.rows();
    const entries = [];
    for (const [index, { inputs, values }] of rows.entries()) {
      const row = index + 1;
      if (!values.name && (values.affiliation || values.status || values.note || values.sanction || values.relay)) {
        inputs.name.focus();
        return { error: `Row ${row}: add a name to every row that has other information, or clear that row.` };
      }
      if (!values.name) continue;
      const problem = getCharges().validate({ ...values, reason: values.note });
      if (problem) {
        inputs[problem.field === "reason" ? "note" : problem.field].focus();
        return { error: `Row ${row} (${values.name}): ${problem.message}` };
      }
      entries.push({
        row,
        ...values,
        method,
        sanction: values.sanction || null,
        ...getCharges().read(values),
        relay: values.relay || null
      });
    }
    if (!entries.length) {
      rows[0]?.inputs.name.focus();
      return { error: "Enter at least one target before submitting." };
    }
    return { entries };
  }

  window.addEventListener("beforeunload", (event) => { if (table.rows().some(({ values }) => values.name || values.note)) event.preventDefault(); });

  recorderFormEl.addEventListener("submit", async (event) => {
    event.preventDefault();
    const { entries, error } = collectEntries();
    if (error) return say(error);

    table.setDisabled(true);
    submitBatchBtn.disabled = true;
    say("Submitting trace batch…");
    try {
      const { results, notice } = await onSubmitTraceBatch(entries);
      table.reset();
      say([...describeResults(results), ...followUp(results), notice].filter(Boolean).join("\n"));
    } catch (submitError) {
      console.error(submitError);
      say(`Could not submit the trace batch. ${submitError.message ?? "Check your connection and try again."}`);
    } finally {
      submitBatchBtn.disabled = false;
      table.setDisabled(false);
    }
  });

  return {
    ensureRows: table.ensureRows,
    clear() {
      table.clear();
      say("");
    },
    refresh() {
      part(rootEl, "intro").textContent = text(intro, { status: getStatuses().defaultCode || "the default status" });
      renderStatusKey(keyEl);
      const lists = Object.entries(options).map(([name, list]) => [name, list()]);
      for (const { inputs } of table.rows()) for (const [name, list] of lists) setOptions(inputs[name], list);
      refreshRows();
    }
  };
}
