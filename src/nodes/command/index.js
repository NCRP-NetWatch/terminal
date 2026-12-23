import { createSectionSwitcher } from "../../ui/navigation.js";
import { fillDatalist, part, sectionsOf, writeTo } from "../../ui/dom.js";
import { attempt } from "../../ui/forms.js";
import { RELOAD_FAILED, readHistory, reloadIfRefused, reloaded, rowsIf, unwrap } from "../../db.js";
import { aggregateBudgetRows, getOpenCommitments, toLedgerEntry, validateLedgerBatch } from "../../rules/budget.js";
import { createCodeBook } from "../../rules/watchtower.js";
import { createBudgetView } from "./budget-view.js";
import { DATAFORT_READERS, createDatafort } from "./datafort.js";
import { createPersonnelRoster } from "../../ui/personnel-roster.js";
import { createOversight } from "./oversight.js";
import { createClassifications } from "./classifications.js";
import { createRegister } from "./register.js";
import { createPurchaseForm } from "./purchase-form.js";
import { createPurchaseRequests } from "./purchase-requests.js";
import { createAffairs } from "../callbox/affairs.js";
import { createCallbox } from "../callbox/index.js";
import { createCorrespondence } from "../collator/documents.js";
import { createCollator } from "../collator/index.js";

const SECTIONS = [
  { id: "oversight", icon: "command", label: "INTERNAL AFFAIRS", capability: "affairs.internal" },
  { id: "personnel", icon: "personnel", label: "PERSONNEL ROSTER", capability: "personnel.view" },
  { id: "register", icon: "documents", label: "REGISTER", capability: "register.view" },
  { id: "budget", icon: "budget-ledger", label: "BUDGET", capability: ["budget.view", "budget.request", "budget.manage"] },
  { id: "classifications", icon: "maintenance", label: "CLASSIFICATIONS", capability: "classifications.manage" },
  { id: "datafort", icon: "depot-log", label: "DATAFORT LOGS", capability: DATAFORT_READERS }
];
const BUDGET_READERS = SECTIONS.find((section) => section.id === "budget").capability;

export function createCommandNode({ viewEl, subNavEl, subnodeNavEl, subnodes, dialog, activeNodeNames, table, readRows, rpc, getAccess, can, sees, clearance, text, peer, ensure, open, lists, documents, paperwork, images, pendingIn, personnel: files }) {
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

  const canPostBudget = () => can("budget.manage");
  const getFunds = () => can("budget.view") ? budgetSummary.rows.filter((row) => row.status !== "NO INITIAL DEPOSIT") : fundDirectory;
  const getAgentName = (userId) => agentNames.get(userId) || (userId === getAccess().userId ? getAccess().agentName : undefined);
  const affairs = createAffairs({ documents, paperwork, getAccess, sections: sectionsOf(sections.callbox), openAgreement: (id) => callbox.revealAgreement(id), dialog, rpc, can, text, peer, ensure, open, openLetter: (id) => callbox.openLetter(id), composeLetter: (id) => callbox.composeLetter(id) });
  const letters = createCorrespondence({ rootEl: sectionsOf(sections.collator).correspondence, dialog, feed: documents, rpc, getAccess, can, affairs,
    back: (id) => { open("callbox", callbox.returnPage()); if (callbox.returnPage() === "agreements") affairs.reveal(id); },
    backLabel: () => callbox.returnPage() === "relationships" ? "Return to relationship" : "Return to agreement"
  });
  const callbox = createCallbox({ affairs, letters, pendingIn, paperwork, rootEl: sections.callbox, navEl: subnodeNavEl, dialog, images, rpc, getAccess, can, sees, clearance, text });
  const classifications = createClassifications({ rootEl: sections.classifications, rpc, can, lists });
  const datafort = createDatafort({ rootEl: sections.datafort, rpc, can, sees, peer, ensure, dialog, text, personnel: files });
  const openCase = async (id) => {
    await ensure("watchtower");
    const intel = peer("watchtower").intel;
    if (!intel.cases().some((row) => row.id === id)) throw new Error("This case is no longer available.");
    intel.openCase(id);
  };
  const personnel = (id) => files.canOpen(id) && {
    label: "Open personnel file",
    open: () => files.open(id)
  };
  const submissions = () => paperwork.records().filter((row) => row.can_decide);
  const openEntry = (entry) => { dialog.close(); open("command", "register"); register.reveal(entry); };
  const oversight = createOversight({ rootEl: sections.oversight, paperwork, openCase, personnel,
    entries: (id) => can("register.view") && id ? register.forMember(id) : [],
    openEntry
  });
  const register = createRegister({ rootEl: sections.register, dialog, rpc, can, text, getAccess, openCase, reloadRoster: () => roster.load() });
  const collator = createCollator({ paperwork, letters, rootEl: sections.collator, navEl: subnodeNavEl, dialog, rpc, getAccess, can, clearance, text, documents });
  const inners = { callbox, collator };
  const hideInners = () => Object.values(inners).forEach((controller) => controller.hide());
  const switcher = createSectionSwitcher({
    sections,
    items: [...SECTIONS, ...subnodes],
    can: sees, clearance,
    pendingIn: () => pendingIn("command"),
    getCount: (id) => id === "budget" ? purchaseRequests.getPending() : id === "personnel" && roster.loaded() ? roster.awaiting() + submissions().length : undefined,
    onShow: (id, section) => {
      for (const [name, controller] of Object.entries(inners)) if (name !== id) controller.hide();
      if (inners[id]) return inners[id].show(section);
      if (id === "oversight") oversight.render();
      if (id === "budget") renderBudget();
      if (id === "classifications") classifications.render();
      if (id === "datafort") datafort.render();
      if (id === "register") register.render();
    }
  });

  async function loadAgentNames() {
    const access = getAccess();
    const data = await readRows("profiles", "user_id, agent_name");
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
      readHistory(table("command_budget_ledger"),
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
    part(budgetEl, "budget-form").closest("aside").hidden = !can("budget.request") && !canPostBudget();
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
  const loads = {
    oversight: () => register.load(),
    personnel: () => Promise.all([register.load(), roster.load()]).then(roster.refresh),
    register: () => register.load(),
    async budget() {
      await Promise.all([can("budget.view") && loadAgentNames(), loadBudget(), loadCodes()]);
      if (can("budget.request") || sees("budget.manage")) await purchaseRequests.load();
    },
    datafort: () => datafort.reload(),
    affairs: () => affairs.load(),
    ncpd: () => callbox.loadNcpd(),
    collator: () => affairs.load()
  };

  async function loadCodes() {
    const access = getAccess();
    const rows = await rowsIf(BUDGET_READERS.some(can), () => readRows("command_codes", "category, code, label, tone, sort_order, retired_at"));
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
    if (!await attempt([submitButton], say, "Posting…", "Could not post to the budget ledger.", () => unwrap(table("command_budget_ledger").insert(batch)).catch(reloadIfRefused(loadLedger)))) return;
    rpc.changed("command_budget_ledger");
    const fresh = await reloaded(loadLedger);
    afterPost();
    submitButton.disabled = false;
    say(fresh ? successText : RELOAD_FAILED);
  }

  const roster = createPersonnelRoster({ submissions, files, register, rootEl: sections.personnel, dialog, rpc, getAccess });
  paperwork.listen(roster.refresh);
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
    table,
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
    get section() { return switcher.active === "callbox" ? callbox.section : switcher.active; },
    load: async (section) => loads[section]?.(),
    reset() {
      roster.reset();
      register.reset();
      oversight.reset();
      datafort.reset();
      classifications.reset();
      codes = createCodeBook();
      agentNames = new Map();
      fundDirectory = [];
      replaceLedgerRows([]);
      purchaseRecords = new Map();
      purchaseRequests.clear();
      letters.reset();
      callbox.reset();
      collator.reset();
      switcher.reset();
    },
    connect() {
      affairs.connect();
      const route = (label, node, section, capability) => () => sees(capability) && { label, open: () => open(node, section) };
      paperwork.connect("agreement", {
        destination: route("Choose agreement", "callbox", "agreements", "affairs.view"),
        source: (row) => can("affairs.view") && {
          label: "Open agreement",
          open() { open("callbox", "agreements"); affairs.reveal(row.agreement_id); }
        }
      });
      paperwork.connect("personnel", {
        destination: route("Choose agent", "command", "personnel", "personnel.view"),
        source: (row) => personnel(row.subject)
      });
      for (const flow of ["intake", "review", "decision"]) paperwork.connect(flow, {
        destination: route("Internal Affairs", "command", "oversight", "affairs.internal"),
        source: (row) => sees("affairs.internal") && {
          label: "Open review",
          open() {
            dialog.close();
            open("command", "oversight");
            oversight.reveal(row.workflow === "intake" ? row.id : row.parent_id, row.id);
          }
        }
      });
      paperwork.connect("case", {
        destination: route("Choose case", "watchtower", "cases", "watchtower.refer"),
        source: (row) => sees("watchtower.refer") && { label: "Open case", open: () => openCase(row.case_id) }
      });
      paperwork.connect("trace", {
        destination: route("Choose trace", "watchtower", "database", "watchtower.view"),
        source: (row) => sees("watchtower.note") && {
          label: "Open target file",
          async open() {
            await ensure("watchtower");
            const intel = peer("watchtower").intel;
            const target = intel.findTargetById(row.target_id);
            if (!target) throw new Error("This target is no longer available.");
            intel.openTarget(target);
          }
        }
      });
    },
    async openRegister(id) {
      await ensure("command", "register");
      openEntry(register.find(id));
    },
    async manage(id) {
      await ensure("command", "personnel");
      open("command", "personnel");
      return roster.manage(id);
    },
    pending: switcher.pending,
    subnodes: { callbox: { pending: callbox.pending }, collator: { pending: collator.pending } },
    show: (id, section) => switcher.show(subNavEl, id, section),
    hide: hideInners
  };
}
