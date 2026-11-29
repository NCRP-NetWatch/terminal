import { getWorldFiscalYear } from "../dates.js";
import { element, fillDatalist } from "../dom.js";
import { compareText, normalizeCode } from "../format.js";
import { OBJECT_CODES, findFundOwnerNode, getReferenceLabel } from "./budget-ledger.js";

const REQUEST_ACTIONS = ["commit", "payNow"];
const OPEN_PURCHASE_ACTIONS = ["pay", "cancel"];
const DETAIL_ACTIONS = ["commit", "payNow", "credit"];
const ACTION_ENTRY_TYPES = { commit: "ENCUMBRANCE", payNow: "PURCHASE", pay: "PURCHASE", cancel: "LIQUIDATION", credit: "CREDIT", addMoney: "DEPOSIT" };
const NO_DEPOSIT_MESSAGE = "Choose a Fund with an initial deposit.";
const OVER_AVAILABLE_MESSAGE = "Amount exceeds the Fund's available balance.";

export function createPurchaseForm({
  budgetFormContentEl,
  entryContentEl,
  activeNodeNames,
  getSupabaseClient,
  isFinanceUser,
  canSubmitRequest,
  getLedgerRows,
  getBudgetSummary,
  getOpenCommitments,
  getFundSummary,
  postLedgerEntries,
  notifyBudget,
  reloadLedger,
  reloadPurchaseRequests,
  formatAmount
}) {
  const form = budgetFormContentEl.querySelector("[data-budget-form]");
  const actionInput = form.querySelector("[data-purchase-action]");
  const newPurchaseFields = form.querySelector("[data-new-purchase-fields]");
  const existingPurchaseField = form.querySelector("[data-existing-purchase-field]");
  const fundInput = form.querySelector("[data-purchase-fund]");
  const nodeInput = form.querySelector("[data-purchase-node]");
  const objectInput = form.querySelector("[data-purchase-object]");
  const openPurchaseInput = form.querySelector("[data-purchase-open]");
  const amountInput = form.querySelector("[data-purchase-amount]");
  const reasonInput = form.querySelector("[data-purchase-reason]");
  const summary = form.querySelector("[data-purchase-summary]");
  const message = form.querySelector("[data-purchase-message]");
  const submitButton = form.querySelector("[data-purchase-submit]");
  const fundSuggestions = form.querySelector("#purchaseFundSuggestions");
  const lists = {
    fund_code: { listEl: entryContentEl.querySelector("#budgetFundSuggestions"), defaults: [] },
    object_code: { listEl: form.querySelector("#budgetObjectSuggestions"), defaults: OBJECT_CODES }
  };

  budgetFormContentEl.querySelector("[data-object-code-key]").replaceChildren(...OBJECT_CODES.map((code) => {
    const item = element("div", "key-item");
    item.append(element("dt", "", code));
    return item;
  }));

  const getOpenPurchase = (rowId) => getOpenCommitments().find((purchase) => purchase.id === rowId);
  const getPurchaseNodeForFund = (fundCode) => findFundOwnerNode(getLedgerRows(), fundCode);
  const exceedsNote = (exceeds) => exceeds ? " · Amount exceeds balance" : "";

  function updateSummary() {
    if (!isFinanceUser()) {
      summary.textContent = canSubmitRequest()
        ? "This budget request will be sent to a FINANCE reviewer for approval."
        : "This rank cannot submit budget requests.";
      return;
    }

    const action = actionInput.value;
    const amount = Number(amountInput.value);
    if (OPEN_PURCHASE_ACTIONS.includes(action)) {
      const purchase = getOpenPurchase(openPurchaseInput.value);
      const cash = (purchase && getFundSummary(purchase.fund_code)?.actuals) || 0;
      const exceeds = purchase && Number.isFinite(amount) && (amount > purchase.open_amount || (action === "pay" && amount > cash));
      summary.textContent = purchase
        ? `Purchase ID ${purchase.ref_id} · Open ${formatAmount(purchase.open_amount)} · Cash ${formatAmount(cash)}${exceedsNote(exceeds)}`
        : "Select an open purchase.";
      return;
    }

    const fund = getFundSummary(fundInput.value);
    if (!fund) {
      summary.textContent = "Select a Fund with an initial deposit.";
      return;
    }
    const addsCash = action === "addMoney";
    const exceeds = DETAIL_ACTIONS.includes(action) && Number.isFinite(amount) && amount > fund.available;
    summary.textContent = `${addsCash ? "Cash" : "Available"} ${formatAmount((addsCash ? fund.actuals : fund.available) || 0)}${exceedsNote(exceeds)}`;
  }

  function updateFields() {
    const finance = isFinanceUser();
    for (const option of actionInput.options) option.hidden = !finance && !REQUEST_ACTIONS.includes(option.value);
    if (!finance && !REQUEST_ACTIONS.includes(actionInput.value)) actionInput.value = "commit";

    const action = actionInput.value;
    const usesOpenPurchase = OPEN_PURCHASE_ACTIONS.includes(action);
    const needsPurchaseDetails = DETAIL_ACTIONS.includes(action);
    newPurchaseFields.hidden = usesOpenPurchase;
    existingPurchaseField.hidden = !usesOpenPurchase;
    fundInput.disabled = usesOpenPurchase;
    fundInput.required = !usesOpenPurchase;
    for (const input of [nodeInput, objectInput]) {
      input.disabled = usesOpenPurchase || !needsPurchaseDetails;
      input.required = needsPurchaseDetails;
      input.closest("label").hidden = !needsPurchaseDetails;
    }
    openPurchaseInput.disabled = !usesOpenPurchase;
    openPurchaseInput.required = usesOpenPurchase;
    submitButton.textContent = finance ? actionInput.options[actionInput.selectedIndex].textContent : "Submit for approval";
    submitButton.disabled = usesOpenPurchase && !openPurchaseInput.value;
    updateSummary();
  }

  function renderSuggestions() {
    for (const [field, { listEl, defaults }] of Object.entries(lists)) {
      const used = getLedgerRows().map((row) => row[field]).filter((value) => value && !defaults.includes(value)).sort(compareText);
      fillDatalist(listEl, [...new Set([...defaults, ...used])]);
    }

    const previousFund = fundInput.value;
    const funds = getBudgetSummary().rows.filter((row) => row.status !== "NO INITIAL DEPOSIT");
    fundSuggestions.replaceChildren(...funds.map((fund) => new Option(`${fund.fund_code} · ${fund.node || "NODE unassigned"}`, fund.fund_code)));
    fundInput.value = previousFund;

    const selectedNode = nodeInput.value;
    nodeInput.replaceChildren(new Option("Choose NODE", ""), ...activeNodeNames.map((node) => new Option(node, node)));
    if (activeNodeNames.includes(selectedNode)) nodeInput.value = selectedNode;

    const selectedPurchaseId = openPurchaseInput.value;
    const openPurchases = getOpenCommitments();
    openPurchaseInput.replaceChildren(new Option("Choose Purchase ID", ""), ...openPurchases.map((purchase) => new Option(
      `${purchase.ref_id} · ${purchase.fund_code} · ${purchase.division || "NODE"} / ${purchase.object_code || "OBJCODE"} · Open ${formatAmount(purchase.open_amount)}`,
      purchase.id
    )));
    if (openPurchases.some((purchase) => purchase.id === selectedPurchaseId)) openPurchaseInput.value = selectedPurchaseId;
    updateFields();
  }

  function createPurchaseId(prefix) {
    return `${prefix}-${getWorldFiscalYear()}-${crypto.randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`;
  }

  function resetForm() {
    form.reset();
    renderSuggestions();
  }

  async function submitRequest(action, amount, reason) {
    if (!isFinanceUser() && !canSubmitRequest()) return "This rank cannot submit budget requests.";
    const fundCode = normalizeCode(fundInput.value);
    const node = nodeInput.value;
    const objectCode = objectInput.value.trim();
    if (!fundCode) return "Enter a Fund.";
    if (!activeNodeNames.includes(node)) return "Choose an active NODE.";
    if (!objectCode) return "Enter an OBJCODE.";
    if (isFinanceUser()) {
      const fund = getFundSummary(fundCode);
      if (!fund) return NO_DEPOSIT_MESSAGE;
      if (amount > fund.available) return OVER_AVAILABLE_MESSAGE;
    }

    const purchaseId = createPurchaseId("P");
    submitButton.disabled = true;
    message.textContent = "Submitting purchase…";
    try {
      const { data, error } = await getSupabaseClient().rpc("submit_command_purchase_request", {
        p_purchase_id: purchaseId,
        p_fiscal_year: getWorldFiscalYear(),
        p_fund_code: fundCode,
        p_division: node,
        p_object_code: objectCode,
        p_entry_type: ACTION_ENTRY_TYPES[action],
        p_amount: amount,
        p_memo: reason
      });
      if (error) throw error;

      const result = Array.isArray(data) ? data[0] : data;
      const approved = result?.final_status === "APPROVED";
      let notified = true;
      if (approved && result.posted_ledger_entry_id) {
        notified = await notifyBudget([result.posted_ledger_entry_id]);
        await reloadLedger();
      }
      await reloadPurchaseRequests();
      resetForm();
      actionInput.value = "commit";
      updateFields();
      return approved
        ? `Purchase ${purchaseId} approved and posted automatically.${notified ? "" : " Discord notification could not be sent."}`
        : `Purchase ${purchaseId} submitted for FINANCE approval.`;
    } catch (error) {
      return `Could not submit the purchase. ${error.message || "Try again."}`;
    } finally {
      submitButton.disabled = false;
    }
  }

  function buildFinanceEntry(action, amount, reason) {
    const base = { fiscal_year: getWorldFiscalYear(), entry_type: ACTION_ENTRY_TYPES[action], amount, memo: reason };

    if (OPEN_PURCHASE_ACTIONS.includes(action)) {
      const purchase = getOpenPurchase(openPurchaseInput.value);
      const fund = purchase && getFundSummary(purchase.fund_code);
      if (!purchase || !fund) return { error: "Choose an open Purchase ID." };
      if (amount > purchase.open_amount) return { error: "Amount exceeds the open purchase balance." };
      if (action === "pay" && amount > fund.actuals) return { error: "Amount exceeds the Fund's cash balance." };
      return {
        entry: { ...base, fund_code: purchase.fund_code, division: purchase.division, object_code: purchase.object_code, ref_id: purchase.ref_id },
        successText: `${action === "pay" ? "Payment recorded" : "Commitment released"} for Purchase ID ${purchase.ref_id}.`
      };
    }

    const fund = getFundSummary(fundInput.value);
    if (!fund) return { error: NO_DEPOSIT_MESSAGE };

    if (action === "addMoney") {
      return {
        entry: { ...base, fund_code: fund.fund_code, division: getPurchaseNodeForFund(fund.fund_code), object_code: "", ref_id: null },
        successText: `Money added to ${fund.fund_code}.`
      };
    }

    const objectCode = objectInput.value.trim();
    if (!nodeInput.value || !objectCode) return { error: "Choose a NODE and OBJCODE." };
    if (amount > fund.available) return { error: "Withdrawal exceeds the Fund's available balance." };
    const withdrawalId = createPurchaseId("R");
    return {
      entry: { ...base, fund_code: fund.fund_code, division: nodeInput.value, object_code: objectCode, ref_id: withdrawalId },
      successText: `Money withdrawn · ${getReferenceLabel("CREDIT")} ${withdrawalId}.`
    };
  }

  async function submit(event) {
    event.preventDefault();
    const action = actionInput.value;
    const amount = Number(amountInput.value);
    const reason = reasonInput.value.trim();
    if (!Number.isFinite(amount) || amount <= 0) {
      message.textContent = "Enter an amount greater than zero.";
      return;
    }
    if (!reason) {
      message.textContent = "Enter a reason.";
      return;
    }

    if (REQUEST_ACTIONS.includes(action)) {
      message.textContent = await submitRequest(action, amount, reason);
      return;
    }
    if (!isFinanceUser()) {
      message.textContent = "FINANCE access is required for this budget action.";
      return;
    }

    const { entry, successText, error } = buildFinanceEntry(action, amount, reason);
    if (error) {
      message.textContent = error;
      return;
    }
    await postLedgerEntries([entry], message, submitButton, successText, resetForm);
  }

  form.addEventListener("submit", (event) => void submit(event));
  actionInput.addEventListener("change", () => {
    amountInput.value = "";
    updateFields();
  });
  fundInput.addEventListener("change", () => {
    const node = getPurchaseNodeForFund(fundInput.value);
    if (activeNodeNames.includes(node)) nodeInput.value = node;
    updateSummary();
  });
  nodeInput.addEventListener("change", updateSummary);
  objectInput.addEventListener("input", updateSummary);
  amountInput.addEventListener("input", updateSummary);
  openPurchaseInput.addEventListener("change", () => {
    const purchase = getOpenPurchase(openPurchaseInput.value);
    amountInput.value = purchase ? String(purchase.open_amount) : "";
    updateFields();
  });

  return { renderSuggestions };
}
