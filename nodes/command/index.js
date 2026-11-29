import { filterByCapability, pickAvailable, renderNavButtons } from "../navigation.js";
import { getWorldFiscalYear } from "../dates.js";
import { button, cell, element, linkButton } from "../dom.js";
import { formatEddies, normalizeCode, plural, sortByControl } from "../format.js";
import {
  aggregateBudgetRows,
  filterBudgetSummary,
  getAuditTrail,
  getEntryLabel,
  getOpenCommitments,
  getReferenceLabel,
  isInitialDeposit,
  validateLedgerBatch
} from "./budget-ledger.js";
import { createPersonnelRoster } from "./personnel-roster.js";
import { createPurchaseRequests } from "./purchase-requests.js";
import { createPurchaseForm } from "./purchase-form.js";

const VIEWS = [
  { id: "personnel", label: "PERSONNEL", capability: "personnel.view" },
  { id: "budget-ledger", label: "BUDGET LEDGER", capability: "budget.view" },
  { id: "budget-form", label: "BUDGET FORM", capability: ["budget.request", "budget.manage"] },
  { id: "modify-budget", label: "MODIFY BUDGET", capability: "budget.manage" }
];

const BUDGET_STATUSES = {
  "OVER COMMITTED": "hostile",
  "NEAR LIMIT": "monitored",
  "FULLY COMMITTED": "monitored",
  AVAILABLE: "contained",
  "NO INITIAL DEPOSIT": "neutral"
};

const ENTRY_TYPES = [
  { value: "INITIAL_DEPOSIT", label: "Initial deposit", guidance: "Starts this Fund's budget and cash balance." },
  { value: "ACTUAL", label: "Set cash balance", guidance: "Set the current cash balance before open commitments are deducted." }
];

const ENTRY_FIELDS = [
  { name: "fiscal_year", type: "number", label: "Fiscal year" },
  { name: "fund_code", type: "text", label: "Fund" },
  { name: "entry_type", type: "select", label: "Budget action" },
  { name: "amount", type: "number", label: "Amount" },
  { name: "memo", type: "text", label: "Reason" }
];

const formatAmount = (value) => formatEddies(value, { cents: true });

export function createCommandNode({
  viewEl,
  subNavEl,
  contentEl,
  budgetContentEl,
  budgetFormContentEl,
  entryContentEl,
  notesDialog,
  activeNodeNames = [],
  getSupabaseClient,
  getAccess
}) {
  let ledgerRows = [];
  let agentNames = new Map();
  let activeView = "personnel";
  let budgetSummary = aggregateBudgetRows(ledgerRows);
  let openCommitments = getOpenCommitments(ledgerRows);
  let filteredBudget = { key: undefined, summary: undefined };

  const budgetBody = budgetContentEl.querySelector("[data-budget-body]");
  const budgetStatus = budgetContentEl.querySelector("[data-budget-status]");
  const fundFilter = budgetContentEl.querySelector("[data-budget-fund]");
  const search = budgetContentEl.querySelector("[data-budget-search]");
  const sort = budgetContentEl.querySelector("[data-budget-sort]");
  const totals = budgetContentEl.querySelector("[data-budget-totals]");
  const entryRows = entryContentEl.querySelector("[data-ledger-entry-rows]");
  const entryMessage = entryContentEl.querySelector("[data-ledger-entry-message]");
  const addRow = entryContentEl.querySelector("[data-add-ledger-row]");
  const entryForm = entryContentEl.querySelector("[data-ledger-entry-form]");
  const fundSuggestionsList = entryContentEl.querySelector("#budgetFundSuggestions");
  const purchaseRequestsBody = budgetFormContentEl.querySelector("[data-purchase-requests]");
  const purchaseMessageEl = budgetFormContentEl.querySelector("[data-purchase-message]");
  const requestLogEl = budgetFormContentEl.querySelector("[data-purchase-request-log]");
  const sections = {
    personnel: contentEl,
    "budget-ledger": budgetContentEl,
    "budget-form": budgetFormContentEl,
    "modify-budget": entryContentEl
  };

  const can = (capability) => getAccess().can(capability);
  const isFinanceUser = () => can("budget.manage");
  const canSubmitRequest = () => can("budget.request") && !isFinanceUser();
  const canSeeRequestLog = () => can("budget.view");
  const getCurrentUserId = () => getAccess().userId;
  const getAgentName = (userId) => agentNames.get(userId) || (userId === getAccess().userId ? getAccess().agentName : undefined);

  const roster = createPersonnelRoster({ contentEl, notesDialog, getSupabaseClient, getAccess });

  async function loadAgentNames() {
    const { data, error } = await getSupabaseClient().from("profiles").select("user_id, agent_name");
    if (error) throw error;
    agentNames = new Map((data ?? []).map((profile) => [profile.user_id, profile.agent_name?.trim()]));
  }

  function replaceLedgerRows(rows) {
    ledgerRows = Array.isArray(rows) ? rows : [];
    budgetSummary = aggregateBudgetRows(ledgerRows);
    openCommitments = getOpenCommitments(ledgerRows);
    filteredBudget = { key: undefined, summary: undefined };
  }

  function getBudgetSummary(fundCode = "") {
    const key = normalizeCode(fundCode);
    if (!key) return budgetSummary;
    if (key !== filteredBudget.key) filteredBudget = { key, summary: filterBudgetSummary(budgetSummary, key) };
    return filteredBudget.summary;
  }

  function renderBudget() {
    const result = getBudgetSummary(fundFilter.value);
    totals.textContent = `Held Funds ${formatAmount(result.totalEncumbered)} · Gross Balance ${formatAmount(result.totalActuals)} · Available ${formatAmount(result.totalAvailable)}`;
    const query = search.value.trim().toLocaleLowerCase();
    const matches = result.rows.filter((row) => [row.fund_code, row.node].join(" ").toLocaleLowerCase().includes(query));
    const shown = sortByControl(matches, sort.value, { numericFields: ["available"] });

    budgetBody.replaceChildren(...shown.map((row) => {
      const status = BUDGET_STATUSES[row.status];
      const tr = element("tr", `row-status-${status}`);
      const fundCell = element("td");
      fundCell.append(linkButton(row.fund_code, `View budget history for fund ${row.fund_code}`, () => openAudit({ fundCode: row.fund_code })));
      const statusCell = element("td");
      statusCell.append(element("span", `status-${status}`, row.status));
      tr.append(
        fundCell,
        cell(row.node || "—"),
        cell(row.actuals === undefined ? "—" : formatAmount(row.actuals)),
        cell(formatAmount(row.encumbered)),
        cell(row.available === undefined ? "—" : formatAmount(row.available)),
        statusCell
      );
      return tr;
    }));
    budgetStatus.textContent = `${plural(shown.length, "fund")} shown.`;
  }

  function openAudit(selection) {
    const scope = [
      selection.fiscalYear ? `FY ${selection.fiscalYear}` : "",
      selection.fundCode ? `FUND ${selection.fundCode}` : "",
      selection.division ? `NODE ${selection.division}` : "",
      selection.objectCode ? `OBJCODE ${selection.objectCode}` : "",
      selection.purchaseId ? `PURCHASE ${selection.purchaseId}` : ""
    ].filter(Boolean).join(" / ");
    notesDialog.open({
      kicker: "COMMAND // BUDGET AUDIT",
      title: scope || "ALL ENTRIES",
      blocks: [{ type: "notes", notes: getAuditTrail(ledgerRows, selection).map(toAuditNote), emptyText: "No audit entries found." }]
    });
  }

  function toAuditNote(row) {
    const location = [row.division, row.object_code].filter(Boolean).join(" / ");
    const reference = row.ref_id ? `${getReferenceLabel(row.entry_type).toUpperCase()} ${row.ref_id}` : "";
    return {
      title: `${getEntryLabel(row)} — ${formatAmount(Number(row.amount))}`,
      text: (row.memo || "").replace(/^\[INITIAL DEPOSIT\]\s*/i, "") || "No reason recorded.",
      addedAt: row.created_at,
      author: getAgentName(row.recorded_by) || (isInitialDeposit(row) && !row.recorded_by ? "SYSTEM" : "Unknown agent"),
      meta: [`FY ${row.fiscal_year}`, location, reference].filter(Boolean).join(" · ")
    };
  }

  function createEntryInput({ name, type, label }, values) {
    let input;
    if (type === "select") {
      input = element("select", "field-compact");
      input.append(new Option("Choose budget action", ""), ...ENTRY_TYPES.map((item) => new Option(item.label, item.value)));
    } else {
      input = element("input");
      input.type = type;
      if (type === "number") input.step = name === "amount" ? "0.01" : "1";
      if (name === "amount") {
        input.inputMode = "decimal";
        input.min = "0";
      }
      if (name === "fund_code") input.setAttribute("list", fundSuggestionsList.id);
      if (name === "memo") {
        input.required = true;
        input.maxLength = 500;
        input.placeholder = "Reason for entry";
      }
    }
    input.name = name;
    input.autocomplete = "off";
    input.setAttribute("aria-label", label);
    input.value = values[name] || (name === "fiscal_year" ? String(getWorldFiscalYear()) : "");
    return input;
  }

  function createEntryRow(values = {}) {
    const row = element("tr");
    const inputs = {};
    for (const field of ENTRY_FIELDS) {
      const td = element("td");
      inputs[field.name] = createEntryInput(field, values);
      td.append(inputs[field.name]);
      row.append(td);
    }

    const guidance = element("small", "ledger-entry-guidance");
    guidance.setAttribute("aria-live", "polite");
    inputs.entry_type.after(guidance);
    const updateEntryGuidance = () => {
      const type = inputs.entry_type.value;
      const amountLabel = type === "ACTUAL" ? "Raw cash balance (€$)" : type === "INITIAL_DEPOSIT" ? "Initial deposit (€$)" : "Amount (€$)";
      inputs.amount.setAttribute("aria-label", type === "ACTUAL" ? "Raw actual cash balance (€$)" : amountLabel);
      inputs.amount.placeholder = amountLabel;
      inputs.memo.maxLength = type === "INITIAL_DEPOSIT" ? 480 : 500;
      guidance.textContent = ENTRY_TYPES.find((item) => item.value === type)?.guidance ?? "Choose a budget action.";
    };
    inputs.entry_type.addEventListener("change", updateEntryGuidance);
    updateEntryGuidance();

    const actionCell = element("td");
    actionCell.append(button("Remove", () => {
      if (entryRows.children.length > 1) row.remove();
    }));
    row.append(actionCell);
    return row;
  }

  async function loadLedger() {
    const { data, error } = await getSupabaseClient()
      .from("command_budget_ledger")
      .select("id, created_at, fiscal_year, fund_code, division, object_code, ref_id, entry_type, amount, memo, recorded_by")
      .order("created_at", { ascending: true })
      .order("id", { ascending: true });
    if (error) throw error;
    replaceLedgerRows(data);
    purchaseForm.renderSuggestions();
    if (activeView === "budget-ledger") renderBudget();
  }

  async function notifyBudget(ledgerIds) {
    try {
      const { error } = await getSupabaseClient().functions.invoke("command-budget-discord-notify", {
        body: { ledger_ids: ledgerIds }
      });
      if (error) throw error;
      return true;
    } catch (error) {
      console.error("Budget Discord notification failed", error);
      return false;
    }
  }

  function reportNotification(messageElement, ledgerIds, successText, sent) {
    if (sent) {
      messageElement.textContent = `${successText} Discord notification sent.`;
      return;
    }
    messageElement.textContent = `${successText} Discord notification could not be sent. `;
    const retry = button("Retry notification", async () => {
      retry.disabled = true;
      reportNotification(messageElement, ledgerIds, successText, await notifyBudget(ledgerIds));
    });
    messageElement.append(retry);
  }

  const purchaseRequests = createPurchaseRequests({
    bodyEl: purchaseRequestsBody,
    messageEl: purchaseMessageEl,
    getSupabaseClient,
    getAgentName,
    isFinanceUser,
    formatAmount,
    notifyBudget,
    reloadLedger: loadLedger
  });

  async function loadRequestLog() {
    requestLogEl.hidden = !canSeeRequestLog();
    if (!requestLogEl.hidden) await purchaseRequests.load();
  }

  async function postLedgerEntries(entries, messageElement, submitButton, successText, afterPost) {
    if (!isFinanceUser()) {
      messageElement.textContent = "FINANCE access is required to modify the budget.";
      return false;
    }
    const validation = validateLedgerBatch(entries, ledgerRows, activeNodeNames);
    if (!validation.valid) {
      messageElement.textContent = validation.errors.join(" ");
      return false;
    }
    const userId = getCurrentUserId();
    if (!userId) {
      messageElement.textContent = "Your authenticated profile could not be identified.";
      return false;
    }

    const batch = validation.entries.map((entry) => ({
      id: crypto.randomUUID(),
      ...entry,
      entry_type: entry.entry_type === "INITIAL_DEPOSIT" ? "APPROPRIATION" : entry.entry_type,
      memo: entry.entry_type === "INITIAL_DEPOSIT" ? `[INITIAL DEPOSIT] ${entry.memo}` : entry.memo,
      recorded_by: userId
    }));
    submitButton.disabled = true;
    messageElement.textContent = "Posting…";
    try {
      const { error } = await getSupabaseClient().from("command_budget_ledger").insert(batch);
      if (error) throw error;
      await loadLedger();
      afterPost?.(batch);
      const ledgerIds = batch.map((entry) => entry.id);
      reportNotification(messageElement, ledgerIds, successText, await notifyBudget(ledgerIds));
      return true;
    } catch (error) {
      messageElement.textContent = `Could not post. ${error.message || "Try again."}`;
      return false;
    } finally {
      submitButton.disabled = false;
    }
  }

  const purchaseForm = createPurchaseForm({
    budgetFormContentEl,
    entryContentEl,
    activeNodeNames,
    getSupabaseClient,
    isFinanceUser,
    canSubmitRequest,
    getLedgerRows: () => ledgerRows,
    getBudgetSummary: () => budgetSummary,
    getOpenCommitments: () => openCommitments,
    getFundSummary: (fundCode) => budgetSummary.rows.find((row) => row.fund_code === normalizeCode(fundCode)),
    postLedgerEntries,
    notifyBudget,
    reloadLedger: loadLedger,
    reloadPurchaseRequests: loadRequestLog,
    formatAmount
  });

  async function submitBatch(event) {
    event.preventDefault();
    if (!isFinanceUser()) return;
    const entries = [...entryRows.querySelectorAll("tr")]
      .map((row) => Object.fromEntries([...row.querySelectorAll("[name]")].map((input) => [input.name, input.value])))
      .filter((entry) => ["fund_code", "entry_type", "amount"].some((key) => String(entry[key] || "").trim()));
    if (!entries.length) {
      entryMessage.textContent = "Add at least one entry.";
      return;
    }
    await postLedgerEntries(
      entries,
      entryMessage,
      entryForm.querySelector("[type=submit]"),
      `${plural(entries.length, "entry", "entries")} posted.`,
      () => entryRows.replaceChildren(createEntryRow())
    );
  }

  const getAvailableViews = () => filterByCapability(VIEWS, can);

  function switchView(id) {
    activeView = pickAvailable(getAvailableViews(), id);
    for (const [viewId, sectionEl] of Object.entries(sections)) sectionEl.hidden = viewId !== activeView;
    if (activeView === "budget-ledger") renderBudget();
  }

  fundFilter.addEventListener("input", renderBudget);
  search.addEventListener("input", renderBudget);
  sort.addEventListener("change", renderBudget);
  addRow.addEventListener("click", () => entryRows.append(createEntryRow()));
  entryForm.addEventListener("submit", (event) => void submitBatch(event));

  return {
    async load() {
      if (can("personnel.view")) await roster.load();
      if (can("budget.view")) {
        await loadAgentNames();
        await loadLedger();
      } else {
        purchaseForm.renderSuggestions();
      }
      if (isFinanceUser() && !entryRows.children.length) entryRows.append(createEntryRow());
      await loadRequestLog();
    },
    reset() {
      roster.reset();
      agentNames = new Map();
      replaceLedgerRows([]);
      purchaseRequestsBody.replaceChildren();
      entryRows.replaceChildren();
      activeView = "personnel";
      viewEl.hidden = true;
      for (const sectionEl of Object.values(sections)) sectionEl.hidden = true;
    },
    show() {
      viewEl.hidden = false;
      switchView(activeView);
      renderNavButtons(subNavEl, getAvailableViews(), { activeId: activeView, onSelect: switchView });
    },
    hide() {
      viewEl.hidden = true;
    }
  };
}
