import { element, part } from "../../ui/dom.js";
import { createEntryTable, setOptions } from "../../ui/fields.js";
import { foldText, plural } from "../../rules/format.js";
import { MAX_TRACE_BATCH, NOTE_MAX_LENGTH, RUNNER_FIELDS, SANCTION_OPTIONS, SANCTION_VALUES, getCases, readSanctionValues, validateSanction } from "../../rules/watchtower.js";

const INITIAL_ROW_COUNT = 10;
const DETAIL_FIELDS = ["affiliation", "status"];

function buildColumns(suggestionLists, statusOptions) {
  const runnerColumn = (field) => ({ ...RUNNER_FIELDS[field], list: suggestionLists[field]?.id });
  return [
    runnerColumn("name"),
    runnerColumn("affiliation"),
    { ...RUNNER_FIELDS.status, options: statusOptions },
    {
      fields: [
        {
          name: "sanction",
          label: "Sanction",
          type: "select",
          options: [{ value: "", label: "None" }, ...SANCTION_OPTIONS]
        },
        ...SANCTION_VALUES.map(({ field }) => ({ ...field, hidden: true }))
      ]
    },
    { name: "note", label: "Notes and sanction reason", type: "textarea", rows: 1, maxLength: NOTE_MAX_LENGTH }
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
    if (result.affiliationResult === "kept") lines.push(`Row ${result.row} (${result.name}): affiliation stays ${result.affiliation}; an INVESTIGATIONS flag holder can change it from the target file.`);
  }
  return lines;
}

export function createTraceRecorder({
  rootEl,
  suggestionLists,
  getRecords,
  getNotes,
  getStatuses,
  canLookup,
  canSeeCases,
  onSubmitTraceBatch,
  canRecord
}) {
  const recorderFormEl = part(rootEl, "recorder-form");
  const submitBatchBtn = part(rootEl, "submit");
  const recorderMessageEl = part(rootEl, "recorder-message");
  const say = (text) => { recorderMessageEl.textContent = text; };
  const statusOptions = () => [{ value: "", label: "—" }, ...getStatuses().options()];
  const findRecord = (name) => getRecords().find((record) => foldText(record.name) === foldText(name));

  function describeTarget(name, chosenStatus) {
    if (!name || !canLookup()) return { text: "" };
    const statuses = getStatuses();
    const record = findRecord(name);
    if (!record) {
      const status = statuses.get(chosenStatus || statuses.defaultCode);
      return { text: `New target · filed as ${status?.code ?? "default status"}`, tone: status?.tone };
    }
    const status = statuses.get(record.status);
    const openCases = canSeeCases() ? getCases(getNotes(record)).filter((item) => item.open).length : 0;
    return {
      text: [
        record.status || "No status",
        plural(Number(record.traces) || 0, "prior trace"),
        openCases ? `${plural(openCases, "CASE", "CASES")} OPEN` : "",
        status?.notice ?? ""
      ].filter(Boolean).join(" · "),
      tone: status?.tone
    };
  }

  function refreshRows(rows = table.rows()) {
    const firstRows = new Map();
    rows.forEach(({ inputs, values, contextEl }, index) => {
      for (const { sanction, field } of SANCTION_VALUES) {
        const chosen = inputs.sanction.value === sanction;
        Object.assign(inputs[field.name], { hidden: !chosen, disabled: !chosen, required: chosen });
      }

      const key = foldText(values.name);
      const repeat = key && firstRows.has(key) ? `Same target as row ${firstRows.get(key)}` : "";
      if (key && !firstRows.has(key)) firstRows.set(key, index + 1);
      const context = describeTarget(values.name, values.status);
      contextEl.textContent = [repeat, context.text].filter(Boolean).join(" · ");
      if (context.tone) contextEl.dataset.tone = context.tone;
      else delete contextEl.dataset.tone;
    });
  }

  function attachAutofill(row) {
    let autoFilled = {};
    const fill = () => {
      const target = findRecord(row.inputs.name.value);
      const next = {};
      for (const field of DETAIL_FIELDS) {
        const input = row.inputs[field];
        const wasAutoFilled = Object.hasOwn(autoFilled, field) && input.value === autoFilled[field];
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
    bodyEl: part(rootEl, "recorder-rows"),
    columns: buildColumns(suggestionLists, statusOptions),
    addButton: part(rootEl, "add-row"),
    countEl: part(rootEl, "row-count"),
    maxRows: MAX_TRACE_BATCH,
    initialRows: INITIAL_ROW_COUNT,
    onRowCreate(row) {
      row.contextEl = element("small", "data-label");
      row.contextEl.setAttribute("aria-live", "polite");
      row.inputs.name.after(row.contextEl);
      attachAutofill(row);
      say("");
    },
    onChange: refreshRows,
    onLimit: (max) => say(`A batch can contain up to ${max} rows.`)
  });

  function collectEntries() {
    const rows = table.rows();
    const entries = [];
    for (const [index, { inputs, values }] of rows.entries()) {
      const row = index + 1;
      if (!values.name && (values.affiliation || values.status || values.note || values.sanction)) {
        inputs.name.focus();
        return { error: `Row ${row}: add a name to every row that has other information, or clear that row.` };
      }
      if (!values.name) continue;
      const problem = validateSanction({ ...values, reason: values.note });
      if (problem) {
        inputs[problem.field === "reason" ? "note" : problem.field].focus();
        return { error: `Row ${row} (${values.name}): ${problem.message}` };
      }
      entries.push({
        row,
        ...values,
        sanction: values.sanction || null,
        ...readSanctionValues(values)
      });
    }
    if (!entries.length) {
      rows[0]?.inputs.name.focus();
      return { error: "Enter at least one target before submitting." };
    }
    return { entries };
  }

  part(rootEl, "clear-rows").addEventListener("click", () => {
    table.reset();
    say("");
  });

  window.addEventListener("beforeunload", (event) => { if (table.rows().some(({ values }) => values.name || values.note)) event.preventDefault(); });

  recorderFormEl.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!canRecord()) return;
    const { entries, error } = collectEntries();
    if (error) return say(error);

    table.setDisabled(true);
    submitBatchBtn.disabled = true;
    say("Submitting trace batch…");
    try {
      const { results, notice } = await onSubmitTraceBatch(entries);
      table.reset();
      say([...describeResults(results), notice].join("\n"));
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
      const options = statusOptions();
      for (const { inputs } of table.rows()) setOptions(inputs.status, options);
      refreshRows();
    }
  };
}
