import { createSectionSwitcher } from "../../ui/navigation.js";
import { fillDatalist, part, sectionsOf, writeTo } from "../../ui/dom.js";
import { attempt } from "../../ui/forms.js";
import { RELOAD_FAILED, readHistory, reloadIfRefused, reloaded, rowsIf, unwrap } from "../../db.js";
import { aggregateBudgetRows, getOpenCommitments, validateLedgerBatch } from "../../rules/budget.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { personLabel, recordCode } from "../../rules/format.js";
import { createCodeBook } from "../../rules/watchtower.js";
import { createBudgetView } from "./budget-view.js";
import { DATAFORT_READERS, createDatafort } from "./datafort.js";
import { createPersonnelRoster } from "../../ui/personnel-roster.js";
import { createClassifications } from "./classifications.js";
import { createRegister } from "./register.js";
import { createPurchaseForm } from "./purchase-form.js";
import { createPurchaseRequests } from "./purchase-requests.js";
import { createAffairs } from "../commission/affairs.js";
import { createCommission } from "../commission/index.js";
import { createCorrespondence } from "../collator/documents.js";
import { createCollator } from "../collator/index.js";

const SECTIONS = [
  { id: "personnel", icon: "personnel", label: "PERSONNEL ROSTER", capability: "personnel.view" },
  { id: "register", icon: "documents", label: "REGISTER", capability: "register.view", starts: [["File register entry", "register.write", "add"]] },
  { id: "budget", icon: "budget-ledger", label: "BUDGET", capability: ["budget.view", "budget.request", "budget.manage"] },
  { id: "classifications", icon: "maintenance", label: "CLASSIFICATIONS", capability: "classifications.manage" },
  { id: "datafort", icon: "depot-log", label: "DATAFORT LOGS", capability: DATAFORT_READERS },
  { id: "collator", icon: "collator", label: "COLLATOR", capability: "node.collator", group: true }
];
const BUDGET_READERS = SECTIONS.find((section) => section.id === "budget").capability;

export function createCommandNode({ viewEl, subNavEl, subnodeNavEl, ncpdNavEl, subnodes, dialog, activeNodeNames, table, readRows, rpc, getAccess, can, sees, clearance, text, peer, ensure, open, openCase, openTarget, openGroup, lists, documents, paperwork, images, history, pendingIn, personnel: files }) {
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
  const affairs = createAffairs({ documents, paperwork, personnel: files, getAccess, rootEl: sectionsOf(sections.commission).external, dialog, rpc, can, peer, openGroup, openTarget, open, openLetter: (id) => commission.openLetter(id), composeLetter: (id) => commission.composeLetter(id) });
  const letters = createCorrespondence({ rootEl: sectionsOf(sections.collator).correspondence, dialog, feed: documents, rpc, getAccess, can, affairs,
    back: (id) => { open("commission", "external"); affairs.reveal(id); },
    backLabel: () => "Return to agreement"
  });
  const classifications = createClassifications({ rootEl: sections.classifications, rpc, can, lists });
  const datafort = createDatafort({ rootEl: sections.datafort, rpc, can, sees, peer, ensure, openCase, openTarget, dialog, text, personnel: files, openers: {
    matter: async (id) => openMatter(id),
    register: (id) => openRegister(id),
    async agreement(id) { await ensure("command", "affairs"); commission.openRecord("external", id); }
  } });
  const personnel = (id) => files.canOpen(id) && {
    label: "Open personnel file",
    open: () => files.open(id)
  };
  const submissions = () => paperwork.records().filter((row) => row.can_decide);
  const openEntry = (entry) => { dialog.close(); open("command", "register"); register.reveal(entry); };
  async function openRegister(id) {
    await ensure("command", "register");
    openEntry(register.find(id));
  }
  const openMatter = (id, documentId) => { dialog.close(); commission.openMatter(id, documentId); };
  const register = createRegister({ rootEl: sections.register, dialog, rpc, can, text, getAccess, openCase, reloadRoster: () => roster.load(), personnel: files });
  const commission = createCommission({ affairs, letters, register, pendingIn, paperwork, open, openEntry, openCase, personnel: files, rootEl: sections.commission, navEl: [subnodeNavEl, ncpdNavEl], dialog, images, history, rpc, getAccess, can, sees, clearance, text });
  const collator = createCollator({ paperwork, letters, rootEl: sections.collator, navEl: subnodeNavEl, dialog, rpc, getAccess, can, clearance, text, documents });
  const inners = { commission, collator };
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
    if (fundsEl.hidden) part(budgetEl, "stats").replaceChildren();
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
    personnel: () => Promise.all([register.load(), roster.load()]).then(roster.refresh),
    register: () => register.load(),
    async budget() {
      await Promise.all([can("budget.view") && loadAgentNames(), loadBudget(), loadCodes()]);
      if (can("budget.request") || sees("budget.manage")) await purchaseRequests.load();
    },
    datafort: () => datafort.reload(),
    docket: () => commission.loadDocket(),
    internal: () => commission.loadInternal(),
    affairs: () => affairs.load(),
    ncpd: () => commission.loadNcpd(),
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

    const batch = validation.entries.map((entry) => ({ ...entry, recorded_by: getAccess().userId }));
    if (!await attempt([submitButton], say, "Posting…", "Could not post to the budget ledger.", () => unwrap(table("command_budget_ledger").insert(batch)).catch(reloadIfRefused(loadLedger)))) return;
    rpc.changed("command_budget_ledger");
    const fresh = await reloaded(loadLedger);
    afterPost();
    submitButton.disabled = false;
    say(fresh ? successText : RELOAD_FAILED);
  }

  const roster = createPersonnelRoster({ submissions, personnel: files, entriesOf: (person) => register.forMember(person.user_id), rootEl: sections.personnel, rpc, getAccess });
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
    messageEl: part(budgetEl, "request-message"),
    table,
    rpc,
    getAgentName,
    personnel: files,
    getUserId: () => getAccess().userId,
    canPostBudget,
    reloadBudget: loadBudget,
    onLoad() {
      const requestsEl = part(budgetEl, "purchase-requests").closest("section");
      const formEl = part(budgetEl, "budget-form").closest(".split-layout");
      if (canPostBudget() && purchaseRequests.getPending()) formEl.before(requestsEl);
      else formEl.after(requestsEl);
      if (!viewEl.hidden) switcher.show(subNavEl);
    }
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
    get section() { return switcher.active === "commission" ? commission.section : switcher.active; },
    load: (section) => loads[section]?.(),
    reset() {
      roster.reset();
      register.reset();
      datafort.reset();
      classifications.reset();
      codes = createCodeBook();
      agentNames = new Map();
      fundDirectory = [];
      replaceLedgerRows([]);
      purchaseRecords = new Map();
      purchaseRequests.clear();
      letters.reset();
      commission.reset();
      collator.reset();
      switcher.reset();
    },
    connect() {
      affairs.connect();
      const route = (label, node, section, capability) => () => sees(capability) && { label, open: () => open(node, section) };
      paperwork.connect("agreement", {
        destination: route("Choose agreement", "commission", "external", "affairs.view"),
        source: (row) => can("affairs.view") && {
          label: "Open agreement",
          open() { open("commission", "external"); affairs.reveal(row.agreement_id); }
        }
      });
      paperwork.connect("personnel", {
        destination: route("Choose agent", "command", "personnel", "personnel.view"),
        source: (row) => personnel(row.subject)
      });
      for (const flow of ["intake", "notice", "answer", "review", "decision", "appeal"]) paperwork.connect(flow, {
        destination: () => (sees("affairs.internal") || can("affairs.officer")) && flow !== "intake" && { label: "Internal Affairs", open: () => open("commission", "internal") },
        source: (row) => row.subject !== getAccess().userId && (sees("affairs.internal") || (can("affairs.officer") && !(flow === "intake" && row.is_mine))) && {
          label: "Open matter",
          open: () => openMatter(row.parent_id ?? row.id, row.id)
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
          open: () => openTarget(row.target_id)
        }
      });
    },
    openRegister,
    loadRegister: () => ensure("command", "register"),
    registerEntries: register.forMember,
    appointment: register.appointment,
    pending: switcher.pending,
    pages: () => [...switcher.pages(), ...can("node.collator") ? collator.pages().map((page) => ({ ...page, within: "COLLATOR", path: ["collator", page.id] })) : []],
    path: () => [switcher.active, ...inners[switcher.active]?.path() ?? []],
    finds: [
      { label: "Personnel", capability: "personnel.view", section: "personnel", list: () => roster.all().filter((person) => files.canOpen(person.user_id)).map((person) => ({ title: personLabel(person.agent_name), code: "AGENT", detail: person.rank ?? "Unassigned", open: () => files.open(person.user_id) })) },
      { label: "Register entries", capability: "register.view", section: "register", list: () => register.all().map((entry) => ({ title: entry.title, code: recordCode("REG", entry.id), detail: [entry.subject_name, getWorldDateLabel(entry.effective_at)].filter(Boolean).join(" · "), words: [entry.authority], open: () => openEntry(entry) })) },
      ...commission.finds
    ],
    openDocument(doc) {
      open("command", "collator", doc.letterhead ? "correspondence" : "documents");
      (doc.letterhead ? letters.open : collator.openDocument)(doc.id);
    },
    subnodes: { commission: { pending: commission.pending, pages: commission.pages } },
    openMatter,
    show: (id, section) => switcher.show(subNavEl, id, section),
    hide: hideInners
  };
}
