import { plural } from "../format.js";
import { FINE_RANGE, MAX_TRACE_BATCH as MAX_ROW_COUNT, SANCTIONS, getSanctionTier, validateSanction } from "./rules.js";

const INITIAL_ROW_COUNT = 10;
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

export function createTraceRecorder({
  recorderFormEl,
  recorderRowsEl,
  suggestionLists,
  addRowBtn,
  rowCountEl,
  submitBatchBtn,
  recorderMessageEl,
  getRecords,
  onSubmitTraceBatch,
  canRecord
}) {
  function updateRowCount() {
    const count = recorderRowsEl.childElementCount;
    rowCountEl.textContent = `${count} / ${MAX_ROW_COUNT} rows`;
    addRowBtn.disabled = count >= MAX_ROW_COUNT;
  }

  const getRows = () => [...recorderRowsEl.querySelectorAll("tr")];
  const getRowCounts = (rows) => projectTraceCounts(rows.map((row) => row.querySelector('[name="name"]').value), getRecords());

  function refreshSanctions() {
    const rows = getRows();
    const counts = getRowCounts(rows);
    rows.forEach((row, index) => {
      const select = row.querySelector('[name="sanction"]');
      const fine = row.querySelector('[name="amount"]');
      const tierEl = row.querySelector(".trace-sanction-tier");
      const count = counts[index];
      const allowed = new Set(getSanctionTier(count).allowed.map((option) => option.value));
      for (const option of select.options) {
        if (option.value) option.disabled = !allowed.has(option.value);
      }
      if (select.value && !allowed.has(select.value)) select.value = "";
      select.disabled = count === 0;
      fine.hidden = select.value !== "FINE";
      fine.required = select.value === "FINE";
      tierEl.textContent = count ? `Trace ${count}` : "";
    });
  }

  function buildSanctionCell(rowNumber) {
    const cell = document.createElement("td");
    cell.className = "trace-sanction-cell";
    const select = document.createElement("select");
    select.name = "sanction";
    select.autocomplete = "off";
    select.setAttribute("aria-label", `Row ${rowNumber} sanction`);
    select.append(new Option("None", ""));
    for (const [value, sanction] of Object.entries(SANCTIONS)) {
      select.append(new Option(sanction.label, value));
    }
    const fine = document.createElement("input");
    fine.name = "amount";
    fine.type = "number";
    fine.inputMode = "numeric";
    fine.min = FINE_RANGE.min;
    fine.max = FINE_RANGE.max;
    fine.step = 1;
    fine.placeholder = "€$ amount";
    fine.autocomplete = "off";
    fine.hidden = true;
    fine.setAttribute("aria-label", `Row ${rowNumber} fine in eddies (${FINE_RANGE.min}–${FINE_RANGE.max})`);
    const tier = document.createElement("span");
    tier.className = "trace-sanction-tier";
    tier.setAttribute("aria-hidden", "true");
    select.addEventListener("change", refreshSanctions);
    cell.append(select, fine, tier);
    return cell;
  }

  function addRow() {
    if (recorderRowsEl.childElementCount >= MAX_ROW_COUNT) {
      recorderMessageEl.textContent = `A batch can contain up to ${MAX_ROW_COUNT} rows.`;
      return;
    }

    const rowNumber = recorderRowsEl.childElementCount + 1;
    const row = document.createElement("tr");
    const fields = [
      { name: "name", label: `Row ${rowNumber} target name`, maxLength: 100 },
      { name: "affiliation", label: `Row ${rowNumber} affiliation`, maxLength: 120 },
      { name: "status", label: `Row ${rowNumber} status`, maxLength: 40 },
      { name: "sanction" },
      { name: "note", label: `Row ${rowNumber} notes and sanction reason`, maxLength: 1000 }
    ];
    for (const field of fields) {
      if (field.name === "sanction") {
        row.append(buildSanctionCell(rowNumber));
        continue;
      }
      const cell = document.createElement("td");
      const input = document.createElement(field.name === "note" ? "textarea" : "input");
      input.name = field.name;
      input.autocomplete = "off";
      input.setAttribute("aria-label", field.label);
      input.maxLength = field.maxLength;
      if (suggestionLists[field.name]) input.setAttribute("list", suggestionLists[field.name].id);
      if (field.name === "note") input.rows = 1;
      cell.append(input);
      row.append(cell);
    }

    const nameInput = row.querySelector('[name="name"]');
    const detailsInputs = {
      affiliation: row.querySelector('[name="affiliation"]'),
      status: row.querySelector('[name="status"]')
    };
    let autoFilledDetails = {};
    const fillSavedTargetDetails = () => {
      const target = getRecords().find((record) => nameKey(record.name) === nameKey(nameInput.value));
      const nextAutoFilledDetails = {};
      for (const [field, input] of Object.entries(detailsInputs)) {
        const wasAutoFilled = Object.hasOwn(autoFilledDetails, field) && input.value === autoFilledDetails[field];
        if (target && (!input.value.trim() || wasAutoFilled)) {
          input.value = target[field] ?? "";
          nextAutoFilledDetails[field] = input.value;
        } else if (!target && wasAutoFilled) {
          input.value = "";
        }
      }
      autoFilledDetails = nextAutoFilledDetails;
      refreshSanctions();
    };
    nameInput.addEventListener("input", fillSavedTargetDetails);
    nameInput.addEventListener("change", fillSavedTargetDetails);

    recorderRowsEl.append(row);
    refreshSanctions();
    updateRowCount();
    recorderMessageEl.textContent = "";
  }

  function resetRows() {
    recorderRowsEl.replaceChildren();
    for (let index = 0; index < INITIAL_ROW_COUNT; index += 1) addRow();
  }

  addRowBtn.addEventListener("click", addRow);
  recorderFormEl.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!canRecord()) return;
    refreshSanctions();
    const rows = getRows();
    const counts = getRowCounts(rows);
    const entries = [];
    for (const [index, row] of rows.entries()) {
      const value = (name) => row.querySelector(`[name="${name}"]`).value.trim();
      const entry = {
        name: value("name"),
        affiliation: value("affiliation"),
        status: value("status"),
        note: value("note"),
        sanction: value("sanction"),
        amount: value("amount")
      };
      if (!entry.name && (entry.affiliation || entry.status || entry.note || entry.sanction)) {
        recorderMessageEl.textContent = `Row ${index + 1}: add a name to every row that has other information, or clear that row.`;
        row.querySelector('[name="name"]').focus();
        return;
      }
      if (!entry.name) continue;
      const sanctionError = validateSanction(entry, counts[index]);
      if (sanctionError) {
        recorderMessageEl.textContent = `Row ${index + 1} (${entry.name}): ${sanctionError}`;
        row.querySelector(entry.sanction === "FINE" ? '[name="amount"]' : '[name="sanction"]').focus();
        return;
      }
      entries.push({
        ...entry,
        sanction: entry.sanction || null,
        amount: entry.sanction === "FINE" ? Number(entry.amount) : null
      });
    }

    if (entries.length === 0) {
      recorderMessageEl.textContent = "Enter at least one target before submitting.";
      recorderRowsEl.querySelector('[name="name"]').focus();
      return;
    }

    addRowBtn.disabled = true;
    submitBatchBtn.disabled = true;
    recorderMessageEl.textContent = "Submitting trace batch…";
    try {
      const result = await onSubmitTraceBatch(entries);
      resetRows();
      const sanctions = entries.filter((entry) => entry.sanction).length;
      recorderMessageEl.textContent = `${plural(result.count, "trace")}${sanctions ? ` and ${plural(sanctions, "sanction")}` : ""} recorded.${result.refreshed ? " Watchtower is up to date." : " Saved; the database view will refresh next time you open it."}`;
    } catch (error) {
      console.error(error);
      recorderMessageEl.textContent = `Trace batch was not submitted. ${error.message ?? "Check your connection and try again."}`;
    } finally {
      submitBatchBtn.disabled = false;
      updateRowCount();
    }
  });

  return { resetRows, refreshSanctions };
}
