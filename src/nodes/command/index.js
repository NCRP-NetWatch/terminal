import { createSectionSwitcher } from "../../ui/navigation.js";
import { button, fillDatalist, part, sectionsOf } from "../../ui/dom.js";
import { RELOAD_FAILED, notifyDiscord, reloaded, unwrap } from "../../db.js";
import { formatEddies } from "../../rules/format.js";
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

export function createCommandNode({ viewEl, subNavEl, dialog, activeNodeNames, getSupabaseClient, rpc, getAccess, can }) {
  const sections = sectionsOf(viewEl);
  const budgetFormEl = sections["budget-form"];
  const fundListEl = part(sections["modify-budget"], "fund-suggestions");
  let ledgerRows = [];
  let agentNames = new Map();
  let fundDirectory = [];
  let purchaseRecords = new Map();
  let budgetSummary = aggregateBudgetRows(ledgerRows);
  let openCommitments = getOpenCommitments(ledgerRows);

  const isFinanceUser = () => can("budget.manage");
  const getFunds = () => can("budget.view") ? budgetSummary.rows.filter((row) => row.status !== "NO INITIAL DEPOSIT") : fundDirectory;
  const getAgentName = (userId) => agentNames.get(userId) || (userId === getAccess().userId ? getAccess().agentName : undefined);
  const notifyBudget = (ledgerIds) => notifyDiscord(getSupabaseClient(), "command-budget-discord-notify", { ledger_ids: ledgerIds });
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
    agentNames = new Map(data.map((profile) => [profile.user_id, profile.agent_name?.trim()]));
  }

  function replaceLedgerRows(rows) {
    ledgerRows = rows;
    budgetSummary = aggregateBudgetRows(ledgerRows);
    openCommitments = getOpenCommitments(ledgerRows);
    fillDatalist(fundListEl, budgetSummary.rows.map((row) => row.fund_code));
  }

  async function loadLedger() {
    const [rows, purchases] = await Promise.all([
      unwrap(getSupabaseClient()
        .from("command_budget_ledger")
        .select("id, created_at, fiscal_year, fund_code, division, object_code, ref_id, entry_type, amount, memo, recorded_by")
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })),
      can("armory.view") ? rpc("armory_purchases") : []
    ]);
    replaceLedgerRows(rows);
    purchaseRecords = new Map(purchases.map((purchase) => [purchase.purchase_id, purchase.records]));
    purchaseForm.renderSuggestions();
    if (switcher.active === "budget-ledger") budgetView.render();
  }

  async function loadFunds() {
    if (can("budget.request")) fundDirectory = await rpc("budget_funds");
    purchaseForm.renderSuggestions();
  }

  const loadBudget = () => can("budget.view") ? loadLedger() : loadFunds();

  async function notifyPosted(ledgerId) {
    if (!ledgerId) return "";
    const notified = await notifyBudget([ledgerId]);
    const fresh = await reloaded(loadBudget);
    return `${notified ? "" : " Discord notification could not be sent."}${fresh ? "" : ` ${RELOAD_FAILED}`}`;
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
    const say = (text) => { messageElement.textContent = text; };
    if (!isFinanceUser()) return say("FINANCE authority is required to modify the budget.");
    const validation = validateLedgerBatch(entries, ledgerRows, activeNodeNames);
    if (!validation.valid) return say(validation.errors.join(" "));

    const batch = validation.entries.map((entry) => ({ id: crypto.randomUUID(), ...toLedgerEntry(entry), recorded_by: getAccess().userId }));
    submitButton.disabled = true;
    say("Posting…");
    try {
      await unwrap(getSupabaseClient().from("command_budget_ledger").insert(batch));
    } catch (error) {
      submitButton.disabled = false;
      return say(`Could not post to the budget ledger. ${error.message || "Try again."}`);
    }
    const fresh = await reloaded(loadLedger);
    afterPost();
    submitButton.disabled = false;
    const ledgerIds = batch.map((entry) => entry.id);
    reportNotification(messageElement, ledgerIds, fresh ? successText : RELOAD_FAILED, await notifyBudget(ledgerIds));
  }

  const roster = createPersonnelRoster({ rootEl: sections.personnel, dialog, getSupabaseClient, rpc, getAccess });
  const budgetView = createBudgetView({
    rootEl: sections["budget-ledger"],
    dialog,
    getLedgerRows: () => ledgerRows,
    getBudgetSummary: () => budgetSummary,
    getPurchaseRecords: (purchaseId) => purchaseRecords.get(purchaseId) ?? [],
    getAgentName
  });
  const modifyBudget = createModifyBudget({ rootEl: sections["modify-budget"], activeNodeNames, postLedgerEntries });
  const purchaseRequests = createPurchaseRequests({
    bodyEl: part(budgetFormEl, "purchase-requests"),
    messageEl: part(budgetFormEl, "purchase-message"),
    getSupabaseClient,
    rpc,
    getAgentName,
    getUserId: () => getAccess().userId,
    isFinanceUser,
    notifyPosted,
    onLoad: () => { if (!viewEl.hidden) switcher.show(subNavEl); }
  });
  const purchaseForm = createPurchaseForm({
    rootEl: budgetFormEl,
    activeNodeNames,
    rpc,
    isFinanceUser,
    getLedgerRows: () => ledgerRows,
    getFunds,
    getOpenCommitments: () => openCommitments,
    postLedgerEntries,
    notifyPosted,
    reloadPurchaseRequests: purchaseRequests.load
  });

  return {
    async load() {
      await Promise.all([can("personnel.view") && roster.load(), can("budget.view") && loadAgentNames(), loadBudget()]);
      if (isFinanceUser()) modifyBudget.ensureRows();
      if (can("budget.request") || isFinanceUser()) await purchaseRequests.load();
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
