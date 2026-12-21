import { createSectionSwitcher } from "../../ui/navigation.js";
import { fillDatalist, part, sectionsOf, writeTo } from "../../ui/dom.js";
import { attempt } from "../../ui/forms.js";
import { RELOAD_FAILED, readHistory, reloadIfRefused, reloaded, rowsIf, unwrap } from "../../db.js";
import { aggregateBudgetRows, getOpenCommitments, toLedgerEntry, validateLedgerBatch } from "../../rules/budget.js";
import { createCodeBook } from "../../rules/watchtower.js";
import { createBudgetView } from "./budget-view.js";
import { DATAFORT_READERS, createDatafort } from "./datafort.js";
import { createPersonnelRoster } from "./personnel-roster.js";
import { createOversight } from "./oversight.js";
import { createRegister } from "./register.js";
import { createPurchaseForm } from "./purchase-form.js";
import { createPurchaseRequests } from "./purchase-requests.js";
import { createAffairs } from "../callbox/affairs.js";
import { createCallbox } from "../callbox/index.js";
import { createCollator } from "../collator/index.js";

const SECTIONS = [
  { id: "oversight", icon: "command", label: "INTERNAL AFFAIRS", capability: "affairs.internal" },
  { id: "personnel", icon: "personnel", label: "PERSONNEL ROSTER", capability: "personnel.view" },
  { id: "register", icon: "documents", label: "REGISTER", capability: "register.view" },
  { id: "budget", icon: "budget-ledger", label: "BUDGET", capability: ["budget.view", "budget.request", "budget.manage"] },
  { id: "datafort", icon: "depot-log", label: "DATAFORT LOGS", capability: DATAFORT_READERS }
];
const BUDGET_READERS = SECTIONS.find((section) => section.id === "budget").capability;

export function createCommandNode({ viewEl, subNavEl, subnodeNavEl, subnodes, dialog, activeNodeNames, getSupabaseClient, rpc, getAccess, refreshAccess, can, clearance, text, peer, ensure, open, lists, documents, paperwork }) {
  const sections = sectionsOf(viewEl);
  const budgetEl = sections.budget;
  const fundsEl = part(budgetEl, "funds");
  const fundListEl = part(budgetEl, "fund-suggestions");
  let codes = createCodeBook();
  let ledgerRows = [];
  let agentNames = new Map();
  let fundDirectory = [];
  let purchaseRecords = new Map();
  let budgetSummary = aggregateBudgetRows(ledgerRows);
  let openCommitments = getOpenCommitments(ledgerRows);
  let inner;

  const canPostBudget = () => can("budget.manage");
  const getFunds = () => can("budget.view") ? budgetSummary.rows.filter((row) => row.status !== "NO INITIAL DEPOSIT") : fundDirectory;
  const getAgentName = (userId) => agentNames.get(userId) || (userId === getAccess().userId ? getAccess().agentName : undefined);
  const affairs = createAffairs({ documents, paperwork, getAccess, rootEl: sectionsOf(sections.callbox).agreements, dialog, rpc, can, clearance, text, peer, ensure, open, openLetter: (id) => callbox.openLetter(id), composeLetter: (id) => callbox.composeLetter(id) });
  const callbox = createCallbox({ affairs, documents, paperwork, rootEl: sections.callbox, navEl: subnodeNavEl, dialog, getSupabaseClient, rpc, getAccess, can, clearance, text });
  const datafort = createDatafort({ rootEl: sections.datafort, rpc, can, peer, ensure });
  const openCase = async (id) => { await ensure("watchtower"); peer("watchtower").intel.openCase(id); };
  const oversight = createOversight({ rootEl: sections.oversight, paperwork, openCase });
  const register = createRegister({ rootEl: sections.register, dialog, rpc, can, text, getAccess, openCase, reloadRoster: () => roster.load() });
  const collator = createCollator({ paperwork, affairs, rootEl: sections.collator, navEl: subnodeNavEl, dialog, rpc, getAccess, can, clearance, text, lists, documents });
  const inners = { callbox, collator };
  const hideInners = () => Object.values(inners).forEach((controller) => controller.hide());
  const switcher = createSectionSwitcher({
    sections,
    items: [...SECTIONS, ...subnodes],
    can, clearance,
    getCount: (id) => id === "budget" && canPostBudget() ? purchaseRequests.getPending() : 0,
    onShow: (id) => {
      for (const [name, controller] of Object.entries(inners)) if (name !== id) controller.hide();
      if (inners[id]) return inners[id].show(inner);
      if (id === "oversight") oversight.render();
      if (id === "budget") renderBudget();
      if (id === "datafort") datafort.render();
      if (id === "register") register.render();
    }
  });

  async function loadAgentNames() {
    const access = getAccess();
    const data = await unwrap(getSupabaseClient().from("profiles").select("user_id, agent_name"));
    if (access !== getAccess()) return;
    agentNames = new Map(data.map((profile) => [profile.user_id, profile.agent_name?.trim()]));
  }

  function replaceLedgerRows(rows) {
    ledgerRows = rows;
    budgetSummary = aggregateBudgetRows(ledgerRows);
    openCommitments = getOpenCommitments(ledgerRows);
    fillDatalist(fundListEl, budgetSummary.rows.map((row) => row.fund_code));
  }

  async function loadLedger() {
    const access = getAccess();
    const [rows, purchases] = await Promise.all([
      readHistory(getSupabaseClient().from("command_budget_ledger"),
        "id, created_at, fiscal_year, fund_code, division, object_code, ref_id, entry_type, amount, memo, recorded_by", "created_at", true),
      can("armory.view") ? rpc("armory_purchases") : []
    ]);
    if (access !== getAccess()) return;
    replaceLedgerRows(rows);
    purchaseRecords = new Map(purchases.map((purchase) => [purchase.purchase_id, purchase.records]));
    purchaseForm.renderSuggestions();
    if (switcher.active === "budget") renderBudget();
  }

  function renderBudget() {
    fundsEl.hidden = !can("budget.view");
    if (fundsEl.hidden) part(budgetEl, "budget-totals").replaceChildren();
    else budgetView.render();
  }

  async function loadFunds() {
    if (!can("budget.request")) return;
    const access = getAccess();
    const funds = await rpc("budget_funds");
    if (access !== getAccess()) return;
    fundDirectory = funds;
    purchaseForm.renderSuggestions();
  }

  const loadBudget = () => can("budget.view") ? loadLedger() : loadFunds();

  async function loadCodes() {
    const access = getAccess();
    const rows = await rowsIf(BUDGET_READERS.some(can), () => unwrap(getSupabaseClient().from("command_codes").select("category, code, label, tone, sort_order, retired_at")));
    if (access !== getAccess()) return;
    codes = createCodeBook(rows);
    purchaseForm.renderSuggestions();
  }

  async function postLedgerEntries(entries, messageElement, submitButton, successText, afterPost) {
    const say = writeTo(messageElement);
    if (!canPostBudget()) return say("COMMAND authority is required to change the budget.");
    const validation = validateLedgerBatch(entries, ledgerRows, activeNodeNames);
    if (!validation.valid) return say(validation.errors.join(" "));

    const batch = validation.entries.map((entry) => ({ ...toLedgerEntry(entry), recorded_by: getAccess().userId }));
    if (!await attempt([submitButton], say, "Posting…", "Could not post to the budget ledger.", () => unwrap(getSupabaseClient().from("command_budget_ledger").insert(batch)).catch(reloadIfRefused(loadLedger)))) return;
    const fresh = await reloaded(loadLedger);
    afterPost();
    submitButton.disabled = false;
    say(fresh ? successText : RELOAD_FAILED);
  }

  const roster = createPersonnelRoster({ paperwork, appointment: register.appointment, rootEl: sections.personnel, dialog, rpc, getAccess, refreshAccess });
  const budgetView = createBudgetView({
    rootEl: budgetEl,
    dialog,
    getLedgerRows: () => ledgerRows,
    getBudgetSummary: () => budgetSummary,
    getPurchaseRecords: (purchaseId) => purchaseRecords.get(purchaseId) ?? [],
    getAgentName
  });
  const purchaseRequests = createPurchaseRequests({
    bodyEl: part(budgetEl, "purchase-requests"),
    messageEl: part(budgetEl, "purchase-message"),
    getSupabaseClient,
    rpc,
    getAgentName,
    getUserId: () => getAccess().userId,
    canPostBudget,
    reloadBudget: loadBudget,
    onLoad: () => { if (!viewEl.hidden) switcher.show(subNavEl); }
  });
  const purchaseForm = createPurchaseForm({
    rootEl: budgetEl,
    activeNodeNames,
    rpc,
    canPostBudget,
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
      const access = getAccess();
      await Promise.all([register.load(), can("personnel.view") && roster.load(), can("budget.view") && loadAgentNames(), loadBudget(), loadCodes(), can("node.callbox") && callbox.load(), can("node.collator") && collator.load()]);
      if (access !== getAccess()) return;
      datafort.reload();
      if (can("budget.request") || canPostBudget()) await purchaseRequests.load();
    },
    count: () => rpc("home_pending"),
    reset() {
      roster.reset();
      register.reset();
      oversight.reset();
      datafort.reset();
      codes = createCodeBook();
      agentNames = new Map();
      fundDirectory = [];
      replaceLedgerRows([]);
      purchaseRecords = new Map();
      purchaseRequests.clear();
      callbox.reset();
      collator.reset();
      switcher.reset();
    },
    connect: affairs.connect,
    pending: switcher.pending,
    subnodes: { callbox: { pending: callbox.pending }, collator: { pending: collator.pending } },
    show: (id, section) => {
      inner = section;
      switcher.show(subNavEl, id);
    },
    hide: hideInners
  };
}
