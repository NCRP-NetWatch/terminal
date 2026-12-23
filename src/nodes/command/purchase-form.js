import { fillDatalist, part, writeTo } from "../../ui/dom.js";
import { setOptions } from "../../ui/fields.js";
import { attempt, showField } from "../../ui/forms.js";
import { RELOAD_FAILED, reloadIfRefused, reloaded } from "../../db.js";
import { getWorldFiscalYear } from "../../rules/dates.js";
import { compareText, formatCents, normalizeCode } from "../../rules/format.js";
import { getReferenceLabel, nodeOptions } from "../../rules/budget.js";

const REQUEST_ACTIONS = ["commit", "payNow"];
const OPEN_PURCHASE_ACTIONS = ["pay", "cancel"];
const DETAIL_ACTIONS = ["commit", "payNow", "credit"];
const BALANCE_ACTIONS = ["openFund", "setCash"];
const ACTION_ENTRY_TYPES = { commit: "ENCUMBRANCE", payNow: "PURCHASE", pay: "PURCHASE", cancel: "LIQUIDATION", credit: "CREDIT", addMoney: "DEPOSIT", openFund: "APPROPRIATION", setCash: "ACTUAL" };
const NO_DEPOSIT_MESSAGE = "Choose a fund with an initial deposit.";
const NO_HOLD_MESSAGE = "Choose an open hold.";

export function createPurchaseForm({ rootEl, activeNodeNames, rpc, canPostBudget, getLedgerRows, getObjectCodes, getFunds, getOpenCommitments, postLedgerEntries, reloadBudget, reloadPurchaseRequests }) {
  const form = part(rootEl, "budget-form");
  const { budget_action: actionInput, fund_code: fundInput, division: nodeInput, object_code: objectInput, open_purchase: openPurchaseInput, amount: amountInput, reason: reasonInput } = form.elements;
  const summary = part(form, "purchase-summary");
  const message = part(form, "purchase-message");
  const submitButton = part(form, "purchase-submit");
  const fundSuggestions = part(form, "purchase-fund-suggestions");
  const objectSuggestions = part(form, "object-suggestions");
  const actionNote = part(form, "action-note");

  const say = writeTo(message);
  const getOpenPurchase = (rowId) => getOpenCommitments().find((purchase) => purchase.id === rowId);
  const getFund = (fundCode) => getFunds().find((fund) => fund.fund_code === normalizeCode(fundCode));
  const exceedsNote = (exceeds) => exceeds ? " · Amount exceeds balance" : "";

  function summaryText() {
    if (!canPostBudget()) return "This budget request goes to COMMAND for a decision.";
    const action = actionInput.value;
    const amount = Number(amountInput.value);
    if (action === "openFund") return getFund(fundInput.value) ? `Fund ${normalizeCode(fundInput.value)} is already open.` : "";
    if (OPEN_PURCHASE_ACTIONS.includes(action)) {
      const purchase = getOpenPurchase(openPurchaseInput.value);
      if (!purchase) return NO_HOLD_MESSAGE;
      const cash = getFund(purchase.fund_code)?.actuals || 0;
      const exceeds = amount > purchase.open_amount || (action === "pay" && amount > cash);
      return `Purchase ID ${purchase.ref_id} · Open ${formatCents(purchase.open_amount)} · Cash ${formatCents(cash)}${exceedsNote(exceeds)}`;
    }
    const fund = getFund(fundInput.value);
    if (!fund) return NO_DEPOSIT_MESSAGE;
    const addsCash = action === "addMoney" || action === "setCash";
    const exceeds = DETAIL_ACTIONS.includes(action) && amount > fund.available;
    return `${addsCash ? "Cash" : "Available"} ${formatCents(addsCash ? fund.actuals : fund.available)}${exceedsNote(exceeds)}`;
  }

  const updateSummary = () => { summary.textContent = summaryText(); };

  function updateFields() {
    const poster = canPostBudget();
    for (const option of actionInput.options) option.hidden = !poster && !REQUEST_ACTIONS.includes(option.value);
    if (!poster && !REQUEST_ACTIONS.includes(actionInput.value)) actionInput.value = "commit";

    const action = actionInput.value;
    const usesOpenPurchase = OPEN_PURCHASE_ACTIONS.includes(action);
    showField(form, "fund_code", !usesOpenPurchase);
    showField(form, "open_purchase", usesOpenPurchase);
    showField(form, "division", DETAIL_ACTIONS.includes(action) || action === "openFund");
    showField(form, "object_code", DETAIL_ACTIONS.includes(action));
    amountInput.min = BALANCE_ACTIONS.includes(action) ? "0" : "0.01";
    const chosen = actionInput.options[actionInput.selectedIndex];
    actionNote.textContent = chosen.dataset.note;
    submitButton.textContent = poster ? chosen.textContent : "Submit for approval";
    submitButton.disabled = usesOpenPurchase && !openPurchaseInput.value;
    updateSummary();
  }

  function renderSuggestions() {
    const listed = getObjectCodes().map(({ value }) => value);
    const used = getLedgerRows().map((row) => row.object_code).filter((value) => value && !listed.includes(value)).sort(compareText);
    fillDatalist(objectSuggestions, [...new Set([...listed, ...used])]);
    fundSuggestions.replaceChildren(...getFunds().map((fund) => new Option(`${fund.fund_code} · ${fund.node || "NODE unassigned"}`, fund.fund_code)));
    setOptions(nodeInput, nodeOptions(activeNodeNames));
    if (!fundInput.value && getFunds().length === 1) chooseFund(getFunds()[0].fund_code);
    setOptions(openPurchaseInput, [{ value: "", label: "Choose open hold" }, ...getOpenCommitments().map((purchase) => ({
      value: purchase.id,
      label: `${purchase.ref_id} · ${purchase.fund_code} · ${purchase.division || "NODE"} / ${purchase.object_code || "OBJCODE"} · Open ${formatCents(purchase.open_amount)}`
    }))]);
    updateFields();
  }

  const createPurchaseId = (prefix) => `${prefix}-${getWorldFiscalYear()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

  function chooseFund(code) {
    fundInput.value = code;
    const node = getFund(code)?.node;
    if (activeNodeNames.includes(node)) nodeInput.value = node;
  }

  function resetForm() {
    amountInput.value = "";
    reasonInput.value = "";
    if (actionInput.value === "openFund") fundInput.value = "";
    updateFields();
  }

  async function submitRequest(action, amount, reason) {
    const fundCode = normalizeCode(fundInput.value);
    const node = nodeInput.value;
    const objectCode = objectInput.value.trim();
    if (!fundCode) return say("Enter a fund.");
    if (!activeNodeNames.includes(node)) return say("Choose an active NODE.");
    if (!objectCode) return say("Enter an OBJCODE.");
    const fund = getFund(fundCode);
    if (!fund) return say(NO_DEPOSIT_MESSAGE);
    if (canPostBudget() && amount > fund.available) return say("Amount exceeds the fund's available balance.");

    const purchaseId = createPurchaseId("P");
    const submitted = await attempt([submitButton], say, "Submitting budget request…", "Could not submit the budget request.", () => rpc("submit_command_purchase_request", {
      p_purchase_id: purchaseId,
      p_fiscal_year: getWorldFiscalYear(),
      p_fund_code: fundCode,
      p_division: node,
      p_object_code: objectCode,
      p_entry_type: ACTION_ENTRY_TYPES[action],
      p_amount: amount,
      p_memo: reason
    }).catch(reloadIfRefused(reloadBudget)));
    if (!submitted) return;
    resetForm();
    const approved = submitted.result[0].final_status === "APPROVED";
    if (!await reloaded(reloadPurchaseRequests, approved && reloadBudget)) return say(RELOAD_FAILED);
    say(approved ? `Budget request ${purchaseId} approved and posted automatically.` : `Budget request ${purchaseId} submitted for COMMAND approval.`);
  }

  function buildLedgerEntry(action, amount, reason) {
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

    if (action === "openFund") {
      const fundCode = normalizeCode(fundInput.value);
      return { entry: { ...base, fund_code: fundCode, division: nodeInput.value, object_code: "", ref_id: null }, successText: `Fund ${fundCode} opened.` };
    }

    const fund = getFund(fundInput.value);
    if (!fund) return { error: NO_DEPOSIT_MESSAGE };

    if (action === "addMoney" || action === "setCash") {
      return {
        entry: { ...base, fund_code: fund.fund_code, division: fund.node, object_code: "", ref_id: null },
        successText: action === "setCash" ? `Cash balance for ${fund.fund_code} set.` : `Money added to ${fund.fund_code}.`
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
    if (!Number.isFinite(amount) || amount < 0 || (amount === 0 && !BALANCE_ACTIONS.includes(action))) return say("Enter an amount greater than zero.");
    if (!reason) return say("Enter a reason.");
    if (REQUEST_ACTIONS.includes(action)) return submitRequest(action, amount, reason);
    if (!canPostBudget()) return say("COMMAND authority is required for this budget action.");
    const { entry, successText, error } = buildLedgerEntry(action, amount, reason);
    if (error) return say(error);
    await postLedgerEntries([entry], message, submitButton, successText, resetForm);
  }

  form.addEventListener("submit", (event) => void submit(event));
  actionInput.addEventListener("change", () => {
    amountInput.value = "";
    updateFields();
  });
  fundInput.addEventListener("change", () => {
    chooseFund(fundInput.value);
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
