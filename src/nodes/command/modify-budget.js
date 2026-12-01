import { element, part } from "../../ui/dom.js";
import { createEntryTable } from "../../ui/fields.js";
import { getWorldFiscalYear } from "../../rules/dates.js";
import { plural } from "../../rules/format.js";
import { MAX_LEDGER_BATCH } from "../../rules/budget.js";

const ENTRY_TYPES = [
  { value: "INITIAL_DEPOSIT", label: "Initial deposit", guidance: "Starts this fund's budget and cash balance under the chosen NODE." },
  { value: "ACTUAL", label: "Set cash balance", guidance: "Set the current cash balance before held funds are deducted." }
];

const entryColumns = (fundListId, activeNodeNames) => [
  { name: "fiscal_year", type: "number", label: "Fiscal Year", step: 1 },
  { name: "fund_code", type: "text", label: "Fund", list: fundListId },
  {
    fields: [
      { name: "entry_type", type: "select", label: "Budget Action", className: "field-compact", options: [{ value: "", label: "Choose budget action" }, ...ENTRY_TYPES] },
      { name: "division", type: "select", label: "NODE", className: "field-compact", hidden: true, options: [{ value: "", label: "Choose NODE" }, ...activeNodeNames.map((node) => ({ value: node, label: node }))] }
    ]
  },
  { name: "amount", type: "number", label: "Amount", step: "0.01", min: "0", inputMode: "decimal" },
  { name: "memo", type: "text", label: "Reason", required: true, maxLength: 500, placeholder: "Reason for entry" }
];

function attachEntryGuidance({ inputs }) {
  const guidance = element("small");
  guidance.setAttribute("aria-live", "polite");
  inputs.division.after(guidance);
  const updateEntryGuidance = () => {
    const type = inputs.entry_type.value;
    const amountLabel = type === "ACTUAL" ? "Cash balance (€$)" : type === "INITIAL_DEPOSIT" ? "Initial deposit (€$)" : "Amount (€$)";
    inputs.amount.setAttribute("aria-label", amountLabel);
    inputs.amount.placeholder = amountLabel;
    inputs.memo.maxLength = type === "INITIAL_DEPOSIT" ? 480 : 500;
    inputs.division.hidden = type !== "INITIAL_DEPOSIT";
    if (inputs.division.hidden) inputs.division.value = "";
    guidance.textContent = ENTRY_TYPES.find((item) => item.value === type)?.guidance ?? "Choose a budget action.";
  };
  inputs.entry_type.addEventListener("change", updateEntryGuidance);
  updateEntryGuidance();
}

export function createModifyBudget({ rootEl, activeNodeNames, isFinanceUser, postLedgerEntries }) {
  const form = part(rootEl, "ledger-entry-form");
  const message = part(rootEl, "ledger-entry-message");
  const table = createEntryTable({
    bodyEl: part(rootEl, "ledger-entry-rows"),
    columns: entryColumns(part(rootEl, "fund-suggestions").id, activeNodeNames),
    addButton: part(rootEl, "add-ledger-row"),
    maxRows: MAX_LEDGER_BATCH,
    onLimit: (max) => { message.textContent = `A batch can contain up to ${max} rows.`; },
    removable: true,
    defaults: () => ({ fiscal_year: String(getWorldFiscalYear()) }),
    onRowCreate: attachEntryGuidance
  });

  async function submit(event) {
    event.preventDefault();
    if (!isFinanceUser()) return;
    const entries = table.rows()
      .map((row) => row.values)
      .filter((entry) => ["fund_code", "entry_type", "amount"].some((key) => entry[key]));
    if (!entries.length) {
      message.textContent = "Add at least one entry.";
      return;
    }
    await postLedgerEntries(
      entries,
      message,
      part(rootEl, "ledger-submit"),
      `${plural(entries.length, "entry", "entries")} posted.`,
      () => table.reset()
    );
  }

  form.addEventListener("submit", (event) => void submit(event));

  return { ensureRows: table.ensureRows, clear: table.clear };
}
