import { createSectionSwitcher } from "../../ui/navigation.js";
import { fillDatalist, part, sectionsOf, writeTo } from "../../ui/dom.js";
import { attempt } from "../../ui/forms.js";
import { RELOAD_FAILED, reloaded, rowsIf, unwrap } from "../../db.js";
import { aggregateBudgetRows, getOpenCommitments, toLedgerEntry, validateLedgerBatch } from "../../rules/budget.js";
import { createCodeBook } from "../../rules/watchtower.js";
import { createBudgetView } from "./budget-view.js";
import { DATAFORT_READERS, createDatafort } from "./datafort.js";
import { createModifyBudget } from "./modify-budget.js";
import { createPersonnelRoster } from "./personnel-roster.js";
import { createPurchaseForm } from "./purchase-form.js";
import { createPurchaseRequests } from "./purchase-requests.js";
import { createCallbox } from "../callbox/index.js";
import { createCollator } from "../collator/index.js";

const SECTIONS = [
  { id: "personnel", icon: "personnel", label: "PERSONNEL ROSTER", capability: "personnel.view" },
  { id: "budget-ledger", icon: "budget-ledger", label: "BUDGET LEDGER", capability: "budget.view" },
  { id: "budget-form", icon: "budget-form", label: "BUDGET FORM", capability: ["budget.request", "budget.manage"] },
  { id: "modify-budget", icon: "modify-budget", label: "MODIFY BUDGET", capability: "budget.manage" },
  { id: "datafort", icon: "depot-log", label: "DATAFORT LOGS", capability: DATAFORT_READERS }
];
const BUDGET_READERS = ["budget.view", "budget.request", "budget.manage"];

export function createCommandNode({ viewEl, subNavEl, subnodeNavEl, subnodes, dialog, activeNodeNames, getSupabaseClient, rpc, getAccess, can, clearance, text, peer, ensure, open }) {
  const sections = sectionsOf(viewEl);
  const budgetFormEl = sections["budget-form"];
  const fundListEl = part(sections["modify-budget"], "fund-suggestions");
  let codes = createCodeBook();
  let ledgerRows = [];
  let agentNames = new Map();
  let fundDirectory = [];
  let purchaseRecords = new Map();
  let budgetSummary = aggregateBudgetRows(ledgerRows);
  let openCommitments = getOpenCommitments(ledgerRows);
  let inner;

  const isFinanceUser = () => can("budget.manage");
  const getFunds = () => can("budget.view") ? budgetSummary.rows.filter((row) => row.status !== "NO INITIAL DEPOSIT") : fundDirectory;
  const getAgentName = (userId) => agentNames.get(userId) || (userId === getAccess().userId ? getAccess().agentName : undefined);
  const callbox = createCallbox({ rootEl: sections.callbox, navEl: subnodeNavEl, dialog, getSupabaseClient, rpc, getAccess, can, clearance, text });
  const datafort = createDatafort({ rootEl: sections.datafort, rpc, can, peer, ensure });
  const collator = createCollator({ rootEl: sections.collator, navEl: subnodeNavEl, dialog, getSupabaseClient, rpc, getAccess, can, clearance, text, peer, open });
  const inners = { callbox, collator };
  const hideInners = () => Object.values(inners).forEach((controller) => controller.hide());
  const switcher = createSectionSwitcher({
    sections,
    items: [...SECTIONS, ...subnodes],
    can, clearance,
    getCount: (id) => id === "budget-form" && isFinanceUser() ? purchaseRequests.getPending().length : 0,
    onShow: (id) => {
      hideInners();
      if (inners[id]) return inners[id].show(inner);
      if (id === "budget-ledger") budgetView.render();
      if (id === "datafort") datafort.render();
    }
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

  async function loadCodes() {
    codes = createCodeBook(await rowsIf(BUDGET_READERS.some(can), () => unwrap(getSupabaseClient().from("command_codes").select("category, code, label, tone, sort_order, retired_at"))));
    purchaseForm.renderSuggestions();
  }

  async function postLedgerEntries(entries, messageElement, submitButton, successText, afterPost) {
    const say = writeTo(messageElement);
    if (!isFinanceUser()) return say("FINANCE authority is required to modify the budget.");
    const validation = validateLedgerBatch(entries, ledgerRows, activeNodeNames);
    if (!validation.valid) return say(validation.errors.join(" "));

    const batch = validation.entries.map((entry) => ({ ...toLedgerEntry(entry), recorded_by: getAccess().userId }));
    if (!await attempt([submitButton], say, "Posting…", "Could not post to the budget ledger.", () => unwrap(getSupabaseClient().from("command_budget_ledger").insert(batch)))) return;
    const fresh = await reloaded(loadLedger);
    afterPost();
    submitButton.disabled = false;
    say(fresh ? successText : RELOAD_FAILED);
  }

  const roster = createPersonnelRoster({ rootEl: sections.personnel, dialog, rpc, getAccess });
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
    reloadBudget: loadBudget,
    onLoad: () => { if (!viewEl.hidden) switcher.show(subNavEl); }
  });
  const purchaseForm = createPurchaseForm({
    rootEl: budgetFormEl,
    activeNodeNames,
    rpc,
    isFinanceUser,
    getLedgerRows: () => ledgerRows,
    getObjectCodes: () => codes.list("object_code"),
    getFunds,
    getOpenCommitments: () => openCommitments,
    postLedgerEntries,
    reloadBudget: loadBudget,
    reloadPurchaseRequests: purchaseRequests.load
  });

  return {
    async load() {
      await Promise.all([can("personnel.view") && roster.load(), can("budget.view") && loadAgentNames(), loadBudget(), loadCodes(), can("node.callbox") && callbox.load(), can("node.collator") && collator.load()]);
      datafort.reload();
      if (isFinanceUser()) modifyBudget.ensureRows();
      if (can("budget.request") || isFinanceUser()) await purchaseRequests.load();
    },
    count: () => Promise.all([can("node.callbox") && callbox.count(), can("node.collator") && collator.count(), isFinanceUser() && purchaseRequests.load()]),
    reset() {
      roster.reset();
      datafort.reset();
      codes = createCodeBook();
      agentNames = new Map();
      fundDirectory = [];
      replaceLedgerRows([]);
      purchaseRecords = new Map();
      purchaseRequests.clear();
      modifyBudget.clear();
      callbox.reset();
      collator.reset();
      switcher.reset();
    },
    connect: collator.connect,
    pending: switcher.pending,
    subnodes: { callbox: { pending: callbox.pending }, collator: { pending: collator.pending } },
    show: (id, section) => {
      inner = section;
      switcher.show(subNavEl, id);
    },
    hide: hideInners
  };
}
