import { element } from "../dom.js";
import { createEntryTable, setOptions } from "../fields.js";
import { plural } from "../format.js";
import { getCaseState } from "./case-file.js";
import { FINE_RANGE, MAX_TRACE_BATCH, NOTE_MAX_LENGTH, RUNNER_FIELDS, SANCTIONS, getSanctionTier, validateSanction } from "./rules.js";

const INITIAL_ROW_COUNT = 10;
const DETAIL_FIELDS = ["affiliation", "status"];
const nameKey = (value) => String(value ?? "").trim().toLocaleLowerCase();

function projectTraceCounts(names, records) {
  const saved = new Map(records.map((record) => [nameKey(record.name), Math.max(0, Number(record.traces) || 0)]));
  const pending = new Map();
  return names.map((name) => {
    const key = nameKey(name);
    if (!key) return 0;
    const count = (saved.get(key) ?? 0) + (pending.get(key) ?? 0) + 1;
    pending.set(key, (pending.get(key) ?? 0) + 1);
    return count;
  });
}

function buildColumns(suggestionLists, statusOptions) {
  const runnerColumn = (field) => ({ ...RUNNER_FIELDS[field], list: suggestionLists[field]?.id });
  return [
    runnerColumn("name"),
    runnerColumn("affiliation"),
    { ...RUNNER_FIELDS.status, options: statusOptions },
    {
      className: "trace-sanction-cell",
      fields: [
        {
          name: "sanction",
          label: "Sanction",
          type: "select",
          options: [{ value: "", label: "None" }, ...Object.entries(SANCTIONS).map(([value, sanction]) => ({ value, label: sanction.label }))]
        },
        {
          name: "amount",
          label: `Fine in eddies (${FINE_RANGE.min}–${FINE_RANGE.max})`,
          type: "number",
          inputMode: "numeric",
          min: FINE_RANGE.min,
          max: FINE_RANGE.max,
          step: 1,
          placeholder: "€$ amount",
          hidden: true
        }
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
  for (const result of results.filter((item) => item.statusResult === "kept")) {
    lines.push(`Row ${result.row} (${result.name}): status stays ${result.status}; ${result.requestedStatus} needs the rank that set it or higher.`);
  }
  return lines;
}

export function createTraceRecorder({
  recorderFormEl,
  recorderRowsEl,
  suggestionLists,
  addRowBtn,
  rowCountEl,
  submitBatchBtn,
  recorderMessageEl,
  getRecords,
  getNotes,
  getStatuses,
  canSeeCases,
  onSubmitTraceBatch,
  canRecord
}) {
  const statusOptions = () => [{ value: "", label: "—" }, ...getStatuses().options()];
  const findRecord = (name) => getRecords().find((record) => nameKey(record.name) === nameKey(name));
  const getRowCounts = (rows) => projectTraceCounts(rows.map((row) => row.values.name), getRecords());

  function describeTarget(name, chosenStatus) {
    if (!name) return { text: "" };
    const statuses = getStatuses();
    const record = findRecord(name);
    if (!record) {
      const status = statuses.get(chosenStatus || statuses.defaultCode);
      return { text: `New target · filed as ${status?.code ?? "default status"}`, tone: status?.tone };
    }
    const status = statuses.get(record.status);
    const caseOpen = canSeeCases() && Boolean(getCaseState(getNotes(record)).current?.open);
    return {
      text: [
        record.status || "No status",
        plural(Number(record.traces) || 0, "prior trace"),
        caseOpen ? "CASE OPEN" : "",
        status?.notice ?? ""
      ].filter(Boolean).join(" · "),
      tone: status?.tone
    };
  }

  function refreshRows(rows = table.rows()) {
    const counts = getRowCounts(rows);
    rows.forEach(({ inputs, values, tierEl, contextEl }, index) => {
      const count = counts[index];
      const allowed = new Set(getSanctionTier(count).allowed.map((option) => option.value));
      for (const option of inputs.sanction.options) {
        if (option.value) option.disabled = !allowed.has(option.value);
      }
      if (inputs.sanction.value && !allowed.has(inputs.sanction.value)) inputs.sanction.value = "";
      inputs.sanction.disabled = count === 0;
      const fine = inputs.sanction.value === "FINE";
      inputs.amount.hidden = !fine;
      inputs.amount.required = fine;
      tierEl.textContent = count ? `Trace ${count}` : "";

      const context = describeTarget(values.name, values.status);
      contextEl.textContent = context.text;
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
    bodyEl: recorderRowsEl,
    columns: buildColumns(suggestionLists, statusOptions),
    addButton: addRowBtn,
    countEl: rowCountEl,
    maxRows: MAX_TRACE_BATCH,
    initialRows: INITIAL_ROW_COUNT,
    onRowCreate(row) {
      row.contextEl = element("small", "trace-target-context");
      row.contextEl.setAttribute("aria-live", "polite");
      row.inputs.name.after(row.contextEl);
      row.tierEl = element("span", "trace-sanction-tier");
      row.tierEl.setAttribute("aria-hidden", "true");
      row.inputs.amount.after(row.tierEl);
      attachAutofill(row);
      recorderMessageEl.textContent = "";
    },
    onChange: (rows) => refreshRows(rows),
    onLimit: (max) => {
      recorderMessageEl.textContent = `A batch can contain up to ${max} rows.`;
    }
  });

  function collectEntries() {
    const rows = table.rows();
    refreshRows(rows);
    const counts = getRowCounts(rows);
    const entries = [];
    for (const [index, { inputs, values }] of rows.entries()) {
      const row = index + 1;
      if (!values.name && (values.affiliation || values.status || values.note || values.sanction)) {
        inputs.name.focus();
        return { error: `Row ${row}: add a name to every row that has other information, or clear that row.` };
      }
      if (!values.name) continue;
      const sanctionError = validateSanction(values, counts[index]);
      if (sanctionError) {
        (values.sanction === "FINE" ? inputs.amount : inputs.sanction).focus();
        return { error: `Row ${row} (${values.name}): ${sanctionError}` };
      }
      entries.push({
        row,
        ...values,
        sanction: values.sanction || null,
        amount: values.sanction === "FINE" ? Number(values.amount) : null
      });
    }
    if (!entries.length) {
      rows[0]?.inputs.name.focus();
      return { error: "Enter at least one target before submitting." };
    }
    return { entries };
  }

  function showMessage(lines) {
    recorderMessageEl.replaceChildren(...lines.map((line, index) => index ? [element("br"), line] : [line]).flat());
  }

  recorderFormEl.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!canRecord()) return;
    const { entries, error } = collectEntries();
    if (error) {
      recorderMessageEl.textContent = error;
      return;
    }

    table.setDisabled(true);
    submitBatchBtn.disabled = true;
    recorderMessageEl.textContent = "Submitting trace batch…";
    try {
      const { results, refreshed } = await onSubmitTraceBatch(entries);
      table.reset();
      showMessage([
        ...describeResults(results),
        refreshed ? "Watchtower is up to date." : "Saved; the database view will refresh next time you open it."
      ]);
    } catch (submitError) {
      console.error(submitError);
      recorderMessageEl.textContent = `Trace batch was not submitted. ${submitError.message ?? "Check your connection and try again."}`;
    } finally {
      submitBatchBtn.disabled = false;
      table.setDisabled(false);
    }
  });

  return {
    ensureRows() {
      if (!table.count()) table.reset();
    },
    clear: table.clear,
    refresh() {
      const options = statusOptions();
      for (const { inputs } of table.rows()) setOptions(inputs.status, options);
      refreshRows();
    }
  };
}
