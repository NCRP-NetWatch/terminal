import { createSectionSwitcher } from "../../ui/navigation.js";
import { button, part, sectionsOf } from "../../ui/dom.js";
import { unwrap } from "../../db.js";
import { SESSION_EXPIRED } from "../../access.js";
import { formatEddies, normalizeCode } from "../../rules/format.js";
import { aggregateBudgetRows, getOpenCommitments, toLedgerEntry, validateLedgerBatch } from "../../rules/budget.js";
import { createBudgetView } from "./budget-view.js";
import { createModifyBudget } from "./modify-budget.js";
import { createPersonnelRoster } from "./personnel-roster.js";
import { createPurchaseForm } from "./purchase-form.js";
import { createPurchaseRequests } from "./purchase-requests.js";

const SECTIONS = [
  { id: "personnel", icon: "personnel", label: "PERSONNEL ROSTER", capability: "personnel.view", stat: "On record" },
  { id: "budget-ledger", icon: "budget-ledger", label: "BUDGET LEDGER", capability: "budget.view", stat: "Available Funds" },
  { id: "budget-form", icon: "budget-form", label: "BUDGET FORM", capability: ["budget.request", "budget.manage"], stat: "Pending" },
  { id: "modify-budget", icon: "modify-budget", label: "MODIFY BUDGET", capability: "budget.manage" }
];

export function createCommandNode({ viewEl, subNavEl, dialog, activeNodeNames, getSupabaseClient, getAccess, can }) {
  const sections = sectionsOf(viewEl);
  const budgetFormEl = sections["budget-form"];
  const requestLogEl = part(budgetFormEl, "purchase-request-log");
  let ledgerRows = [];
  let agentNames = new Map();
  let fundDirectory = [];
  let purchaseRecords = new Map();
  let budgetSummary = aggregateBudgetRows(ledgerRows);
  let openCommitments = getOpenCommitments(ledgerRows);

  const isFinanceUser = () => can("budget.manage");
  const canSubmitRequest = () => can("budget.request") && !isFinanceUser();
  const getFunds = () => can("budget.view") ? budgetSummary.rows.filter((row) => row.status !== "NO INITIAL DEPOSIT") : fundDirectory;
  const getAgentName = (userId) => agentNames.get(userId) || (userId === getAccess().userId ? getAccess().agentName : undefined);
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can,
    getCount: (id) => id === "budget-form" && isFinanceUser() ? purchaseRequests.getPending().length : 0,
    getStats: (id) => ({
      personnel: roster.stats,
      "budget-ledger": () => [["Available Funds", formatEddies(budgetSummary.totalAvailable)]],
      "budget-form": () => [["Pending", purchaseRequests.getPending().length]]
    })[id](),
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
    const [rows, purchases] = await Promise.all([
      unwrap(getSupabaseClient()
        .from("command_budget_ledger")
        .select("id, created_at, fiscal_year, fund_code, division, object_code, ref_id, entry_type, amount, memo, recorded_by")
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })),
      can("armory.view") ? unwrap(getSupabaseClient().rpc("armory_purchases")) : []
    ]);
    replaceLedgerRows(rows);
    purchaseRecords = new Map((purchases ?? []).map((purchase) => [purchase.purchase_id, purchase.records]));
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
    if (!ledgerId) return "";
    const notified = await notifyBudget([ledgerId]);
    await loadLedger();
    return notified ? "" : " Discord notification could not be sent.";
  }

  function reportNotification(messageElement, ledgerIds, successText, sent) {
    messageElement.textContent = `${successText} Discord notification ${sent ? "sent." : "could not be sent. "}`;
    if (sent) return;
    const retry = button("Retry notification", async () => {
      retry.disabled = true;
      reportNotification(messageElement, ledgerIds, successText, await notifyBudget(ledgerIds));
    });
    messageElement.append(retry);
  }

  async function postLedgerEntries(entries, messageElement, submitButton, successText, afterPost) {
    const fail = (text) => { messageElement.textContent = text; return false; };
    if (!isFinanceUser()) return fail("FINANCE authority is required to modify the budget.");
    const validation = validateLedgerBatch(entries, ledgerRows, activeNodeNames);
    if (!validation.valid) return fail(validation.errors.join(" "));
    const userId = getAccess().userId;
    if (!userId) return fail(SESSION_EXPIRED);

    const batch = validation.entries.map((entry) => ({ id: crypto.randomUUID(), ...toLedgerEntry(entry), recorded_by: userId }));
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
      return fail(`Could not post to the budget ledger. ${error.message || "Try again."}`);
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
    getPurchaseRecords: (purchaseId) => purchaseRecords.get(purchaseId) ?? [],
    getAgentName
  });
  const modifyBudget = createModifyBudget({ rootEl: sections["modify-budget"], activeNodeNames, isFinanceUser, postLedgerEntries });
  const purchaseRequests = createPurchaseRequests({
    bodyEl: part(budgetFormEl, "purchase-requests"),
    messageEl: part(budgetFormEl, "purchase-message"),
    getSupabaseClient,
    getAgentName,
    getUserId: () => getAccess().userId,
    isFinanceUser,
    notifyPosted,
    onLoad: () => { if (!viewEl.hidden) switcher.show(subNavEl); }
  });

  async function loadRequestLog() {
    requestLogEl.hidden = !can("budget.view") && !can("budget.request");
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
    getFunds,
    getOpenCommitments: () => openCommitments,
    getFundSummary: (fundCode) => budgetSummary.rows.find((row) => row.fund_code === normalizeCode(fundCode)),
    postLedgerEntries,
    notifyPosted,
    reloadPurchaseRequests: loadRequestLog
  });

  return {
    async load() {
      if (can("personnel.view")) await roster.load();
      if (can("budget.view")) {
        await loadAgentNames();
        await loadLedger();
      } else {
        if (canSubmitRequest()) fundDirectory = await unwrap(getSupabaseClient().rpc("budget_funds")) ?? [];
        purchaseForm.renderSuggestions();
      }
      if (isFinanceUser()) modifyBudget.ensureRows();
      await loadRequestLog();
    },
    reset() {
      roster.reset();
      agentNames = new Map();
      fundDirectory = [];
      replaceLedgerRows([]);
      purchaseRecords = new Map();
      purchaseRequests.clear();
      modifyBudget.clear();
      switcher.reset();
    },
    floors: switcher.floors,
    show: (id) => switcher.show(subNavEl, id)
  };
}
