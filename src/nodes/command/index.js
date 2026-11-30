import { createSectionSwitcher } from "../../ui/navigation.js";
import { button, part, sectionsOf } from "../../ui/dom.js";
import { unwrap } from "../../db.js";
import { formatEddies, normalizeCode } from "../../rules/format.js";
import { aggregateBudgetRows, getOpenCommitments, validateLedgerBatch } from "../../rules/budget.js";
import { createBudgetView } from "./budget-view.js";
import { createModifyBudget } from "./modify-budget.js";
import { createPersonnelRoster } from "./personnel-roster.js";
import { createPurchaseForm } from "./purchase-form.js";
import { createPurchaseRequests } from "./purchase-requests.js";

const VIEWS = [
  { id: "personnel", icon: "personnel", label: "PERSONNEL", capability: "personnel.view" },
  { id: "budget-ledger", icon: "budget-ledger", label: "BUDGET LEDGER", capability: "budget.view" },
  { id: "budget-form", icon: "budget-form", label: "BUDGET FORM", capability: ["budget.request", "budget.manage"] },
  { id: "modify-budget", icon: "modify-budget", label: "MODIFY BUDGET", capability: "budget.manage" }
];

const formatAmount = (value) => formatEddies(value, { cents: true });

export function createCommandNode({ viewEl, subNavEl, dialog, activeNodeNames, getSupabaseClient, getAccess, can }) {
  const sections = sectionsOf(viewEl);
  const budgetFormEl = sections["budget-form"];
  const requestLogEl = part(budgetFormEl, "purchase-request-log");
  let ledgerRows = [];
  let agentNames = new Map();
  let budgetSummary = aggregateBudgetRows(ledgerRows);
  let openCommitments = getOpenCommitments(ledgerRows);

  const isFinanceUser = () => can("budget.manage");
  const canSubmitRequest = () => can("budget.request") && !isFinanceUser();
  const getAgentName = (userId) => agentNames.get(userId) || (userId === getAccess().userId ? getAccess().agentName : undefined);
  const switcher = createSectionSwitcher({
    sections,
    items: VIEWS,
    initial: "personnel",
    can,
    onShow: (id) => id === "budget-ledger" && budgetView.render()
  });

  async function loadAgentNames() {
    const data = await unwrap(getSupabaseClient().from("profiles").select("user_id, agent_name"));
    agentNames = new Map((data ?? []).map((profile) => [profile.user_id, profile.agent_name?.trim()]));
  }

  function replaceLedgerRows(rows) {
    ledgerRows = Array.isArray(rows) ? rows : [];
    budgetSummary = aggregateBudgetRows(ledgerRows);
    openCommitments = getOpenCommitments(ledgerRows);
  }

  async function loadLedger() {
    replaceLedgerRows(await unwrap(getSupabaseClient()
      .from("command_budget_ledger")
      .select("id, created_at, fiscal_year, fund_code, division, object_code, ref_id, entry_type, amount, memo, recorded_by")
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })));
    purchaseForm.renderSuggestions();
    if (switcher.active === "budget-ledger") budgetView.render();
  }

  async function notifyBudget(ledgerIds) {
    try {
      await unwrap(getSupabaseClient().functions.invoke("command-budget-discord-notify", { body: { ledger_ids: ledgerIds } }));
      return true;
    } catch (error) {
      console.error("Budget Discord notification failed", error);
      return false;
    }
  }

  async function notifyPosted(ledgerId) {
    if (!ledgerId) return true;
    const notified = await notifyBudget([ledgerId]);
    await loadLedger();
    return notified;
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
    const userId = getAccess().userId;
    if (!userId) {
      messageElement.textContent = "Your authenticated profile could not be identified.";
      return false;
    }

    const batch = validation.entries.map((entry) => {
      const initial = entry.entry_type === "INITIAL_DEPOSIT";
      return {
        id: crypto.randomUUID(),
        ...entry,
        entry_type: initial ? "APPROPRIATION" : entry.entry_type,
        memo: initial ? `[INITIAL DEPOSIT] ${entry.memo}` : entry.memo,
        recorded_by: userId
      };
    });
    submitButton.disabled = true;
    messageElement.textContent = "Posting…";
    try {
      await unwrap(getSupabaseClient().from("command_budget_ledger").insert(batch));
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

  const roster = createPersonnelRoster({ rootEl: sections.personnel, dialog, getSupabaseClient, getAccess });
  const budgetView = createBudgetView({
    rootEl: sections["budget-ledger"],
    dialog,
    getLedgerRows: () => ledgerRows,
    getBudgetSummary: () => budgetSummary,
    getAgentName,
    formatAmount
  });
  const modifyBudget = createModifyBudget({ rootEl: sections["modify-budget"], isFinanceUser, postLedgerEntries });
  const purchaseRequests = createPurchaseRequests({
    bodyEl: part(budgetFormEl, "purchase-requests"),
    messageEl: part(budgetFormEl, "purchase-message"),
    getSupabaseClient,
    getAgentName,
    isFinanceUser,
    formatAmount,
    notifyPosted
  });

  async function loadRequestLog() {
    requestLogEl.hidden = !can("budget.view");
    if (!requestLogEl.hidden) await purchaseRequests.load();
  }

  const purchaseForm = createPurchaseForm({
    rootEl: budgetFormEl,
    fundListEl: part(sections["modify-budget"], "fund-suggestions"),
    activeNodeNames,
    getSupabaseClient,
    isFinanceUser,
    canSubmitRequest,
    getLedgerRows: () => ledgerRows,
    getBudgetSummary: () => budgetSummary,
    getOpenCommitments: () => openCommitments,
    getFundSummary: (fundCode) => budgetSummary.rows.find((row) => row.fund_code === normalizeCode(fundCode)),
    postLedgerEntries,
    notifyPosted,
    reloadPurchaseRequests: loadRequestLog,
    formatAmount
  });

  return {
    async load() {
      if (can("personnel.view")) await roster.load();
      if (can("budget.view")) {
        await loadAgentNames();
        await loadLedger();
      } else {
        purchaseForm.renderSuggestions();
      }
      if (isFinanceUser()) modifyBudget.ensureRows();
      await loadRequestLog();
    },
    reset() {
      roster.reset();
      agentNames = new Map();
      replaceLedgerRows([]);
      purchaseRequests.clear();
      modifyBudget.clear();
      switcher.reset();
    },
    show: () => switcher.show(subNavEl)
  };
}
