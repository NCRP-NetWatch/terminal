import { fillDatalist, keyList, part } from "../../ui/dom.js";
import { setOptions } from "../../ui/fields.js";
import { showField } from "../../ui/forms.js";
import { RELOAD_FAILED, reloaded } from "../../db.js";
import { getWorldFiscalYear } from "../../rules/dates.js";
import { compareText, formatCents, normalizeCode } from "../../rules/format.js";
import { OBJECT_CODES, getReferenceLabel } from "../../rules/budget.js";

const REQUEST_ACTIONS = ["commit", "payNow"];
const OPEN_PURCHASE_ACTIONS = ["pay", "cancel"];
const DETAIL_ACTIONS = ["commit", "payNow", "credit"];
const ACTION_ENTRY_TYPES = { commit: "ENCUMBRANCE", payNow: "PURCHASE", pay: "PURCHASE", cancel: "LIQUIDATION", credit: "CREDIT", addMoney: "DEPOSIT" };
const NO_DEPOSIT_MESSAGE = "Choose a fund with an initial deposit.";
const NO_HOLD_MESSAGE = "Choose an open hold.";
const OVER_AVAILABLE_MESSAGE = "Amount exceeds the fund's available balance.";

export function createPurchaseForm({ rootEl, activeNodeNames, rpc, isFinanceUser, getLedgerRows, getFunds, getOpenCommitments, postLedgerEntries, notifyPosted, reloadPurchaseRequests }) {
  const form = part(rootEl, "budget-form");
  const { budget_action: actionInput, fund_code: fundInput, division: nodeInput, object_code: objectInput, open_purchase: openPurchaseInput, amount: amountInput, reason: reasonInput } = form.elements;
  const newPurchaseFields = part(form, "new-purchase-fields");
  const summary = part(form, "purchase-summary");
  const message = part(form, "purchase-message");
  const submitButton = part(form, "purchase-submit");
  const fundSuggestions = part(form, "purchase-fund-suggestions");
  const objectSuggestions = part(form, "object-suggestions");

  keyList(part(rootEl, "object-code-key"), OBJECT_CODES.map((term) => ({ term })));

  const say = (text) => { message.textContent = text; };
  const getOpenPurchase = (rowId) => getOpenCommitments().find((purchase) => purchase.id === rowId);
  const getFund = (fundCode) => getFunds().find((fund) => fund.fund_code === normalizeCode(fundCode));
  const exceedsNote = (exceeds) => exceeds ? " · Amount exceeds balance" : "";

  function summaryText() {
    if (!isFinanceUser()) return "This budget request will be sent to a FINANCE reviewer for approval.";
    const action = actionInput.value;
    const amount = Number(amountInput.value);
    if (OPEN_PURCHASE_ACTIONS.includes(action)) {
      const purchase = getOpenPurchase(openPurchaseInput.value);
      if (!purchase) return NO_HOLD_MESSAGE;
      const cash = getFund(purchase.fund_code)?.actuals || 0;
      const exceeds = amount > purchase.open_amount || (action === "pay" && amount > cash);
      return `Purchase ID ${purchase.ref_id} · Open ${formatCents(purchase.open_amount)} · Cash ${formatCents(cash)}${exceedsNote(exceeds)}`;
    }
    const fund = getFund(fundInput.value);
    if (!fund) return NO_DEPOSIT_MESSAGE;
    const addsCash = action === "addMoney";
    const exceeds = DETAIL_ACTIONS.includes(action) && amount > fund.available;
    return `${addsCash ? "Cash" : "Available"} ${formatCents(addsCash ? fund.actuals : fund.available)}${exceedsNote(exceeds)}`;
  }

  const updateSummary = () => { summary.textContent = summaryText(); };

  function updateFields() {
    const finance = isFinanceUser();
    for (const option of actionInput.options) option.hidden = !finance && !REQUEST_ACTIONS.includes(option.value);
    if (!finance && !REQUEST_ACTIONS.includes(actionInput.value)) actionInput.value = "commit";

    const action = actionInput.value;
    const usesOpenPurchase = OPEN_PURCHASE_ACTIONS.includes(action);
    newPurchaseFields.hidden = usesOpenPurchase;
    showField(form, "fund_code", !usesOpenPurchase);
    showField(form, "open_purchase", usesOpenPurchase);
    for (const name of ["division", "object_code"]) showField(form, name, DETAIL_ACTIONS.includes(action));
    submitButton.textContent = finance ? actionInput.options[actionInput.selectedIndex].textContent : "Submit for approval";
    submitButton.disabled = usesOpenPurchase && !openPurchaseInput.value;
    updateSummary();
  }

  function renderSuggestions() {
    const used = getLedgerRows().map((row) => row.object_code).filter((value) => value && !OBJECT_CODES.includes(value)).sort(compareText);
    fillDatalist(objectSuggestions, [...new Set([...OBJECT_CODES, ...used])]);
    fundSuggestions.replaceChildren(...getFunds().map((fund) => new Option(`${fund.fund_code} · ${fund.node || "NODE unassigned"}`, fund.fund_code)));
    setOptions(nodeInput, [{ value: "", label: "Choose NODE" }, ...activeNodeNames.map((node) => ({ value: node, label: node }))]);
    setOptions(openPurchaseInput, [{ value: "", label: "Choose open hold" }, ...getOpenCommitments().map((purchase) => ({
      value: purchase.id,
      label: `${purchase.ref_id} · ${purchase.fund_code} · ${purchase.division || "NODE"} / ${purchase.object_code || "OBJCODE"} · Open ${formatCents(purchase.open_amount)}`
    }))]);
    updateFields();
  }

  const createPurchaseId = (prefix) => `${prefix}-${getWorldFiscalYear()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

  function resetForm() {
    form.reset();
    updateFields();
  }

  async function submitRequest(action, amount, reason) {
    const fundCode = normalizeCode(fundInput.value);
    const node = nodeInput.value;
    const objectCode = objectInput.value.trim();
    if (!fundCode) return "Enter a fund.";
    if (!activeNodeNames.includes(node)) return "Choose an active NODE.";
    if (!objectCode) return "Enter an OBJCODE.";
    const fund = getFund(fundCode);
    if (!fund) return NO_DEPOSIT_MESSAGE;
    if (isFinanceUser() && amount > fund.available) return OVER_AVAILABLE_MESSAGE;

    const purchaseId = createPurchaseId("P");
    submitButton.disabled = true;
    say("Submitting budget request…");
    let result;
    try {
      [result] = await rpc("submit_command_purchase_request", {
        p_purchase_id: purchaseId,
        p_fiscal_year: getWorldFiscalYear(),
        p_fund_code: fundCode,
        p_division: node,
        p_object_code: objectCode,
        p_entry_type: ACTION_ENTRY_TYPES[action],
        p_amount: amount,
        p_memo: reason
      });
    } catch (error) {
      submitButton.disabled = false;
      return `Could not submit the budget request. ${error.message || "Try again."}`;
    }
    resetForm();
    const approved = result.final_status === "APPROVED";
    const notice = approved ? await notifyPosted(result.posted_ledger_entry_id) : "";
    if (!await reloaded(reloadPurchaseRequests)) return RELOAD_FAILED;
    return approved ? `Budget request ${purchaseId} approved and posted automatically.${notice}` : `Budget request ${purchaseId} submitted for FINANCE approval.`;
  }

  function buildFinanceEntry(action, amount, reason) {
    const base = { fiscal_year: getWorldFiscalYear(), entry_type: ACTION_ENTRY_TYPES[action], amount, memo: reason };

    if (OPEN_PURCHASE_ACTIONS.includes(action)) {
      const purchase = getOpenPurchase(openPurchaseInput.value);
      if (!purchase) return { error: NO_HOLD_MESSAGE };
      const fund = getFund(purchase.fund_code);
      if (!fund) return { error: NO_DEPOSIT_MESSAGE };
      if (amount > purchase.open_amount) return { error: "Amount exceeds the open hold." };
      if (action === "pay" && amount > fund.actuals) return { error: "Amount exceeds the fund's cash balance." };
      return {
        entry: { ...base, fund_code: purchase.fund_code, division: purchase.division, object_code: purchase.object_code, ref_id: purchase.ref_id },
        successText: `${action === "pay" ? "Payment recorded" : "Hold released"} for Purchase ID ${purchase.ref_id}.`
      };
    }

    const fund = getFund(fundInput.value);
    if (!fund) return { error: NO_DEPOSIT_MESSAGE };

    if (action === "addMoney") {
      return {
        entry: { ...base, fund_code: fund.fund_code, division: fund.node, object_code: "", ref_id: null },
        successText: `Money added to ${fund.fund_code}.`
      };
    }

    const objectCode = objectInput.value.trim();
    if (!nodeInput.value || !objectCode) return { error: "Choose a NODE and OBJCODE." };
    if (amount > fund.available) return { error: "Withdrawal exceeds the fund's available balance." };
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
    if (!Number.isFinite(amount) || amount <= 0) return say("Enter an amount greater than zero.");
    if (!reason) return say("Enter a reason.");
    if (REQUEST_ACTIONS.includes(action)) return say(await submitRequest(action, amount, reason));
    if (!isFinanceUser()) return say("FINANCE authority is required for this budget action.");
    const { entry, successText, error } = buildFinanceEntry(action, amount, reason);
    if (error) return say(error);
    await postLedgerEntries([entry], message, submitButton, successText, resetForm);
  }

  form.addEventListener("submit", (event) => void submit(event));
  actionInput.addEventListener("change", () => {
    amountInput.value = "";
    updateFields();
  });
  fundInput.addEventListener("change", () => {
    const node = getFund(fundInput.value)?.node;
    if (activeNodeNames.includes(node)) nodeInput.value = node;
    updateSummary();
  });
  amountInput.addEventListener("input", updateSummary);
  openPurchaseInput.addEventListener("change", () => {
    const purchase = getOpenPurchase(openPurchaseInput.value);
    amountInput.value = purchase ? String(purchase.open_amount) : "";
    updateFields();
  });

  return { renderSuggestions };
}
