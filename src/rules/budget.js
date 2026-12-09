import { asOptions, compareText, normalizeCode } from "./format.js";

const ENTRY_TYPES = new Set(["INITIAL_DEPOSIT", "ACTUAL", "DEPOSIT", "ENCUMBRANCE", "LIQUIDATION", "PURCHASE", "CREDIT"]);
const PURCHASE_ACTIONS = new Set(["ENCUMBRANCE", "LIQUIDATION", "PURCHASE", "CREDIT"]);
const cents = (amount) => Math.round(Number(amount) * 100) || 0;
const dollars = (amount) => amount / 100;
const INITIAL_DEPOSIT_MARKER = "[INITIAL DEPOSIT]";
export const OBJECT_CODES = Object.freeze(["EQUIPMENT", "MEDIA", "SERVICES", "VEHICLES", "WEAPONS", "OTHER"]);
export const MAX_LEDGER_BATCH = 30;
export const nodeOptions = (names) => [{ value: "", label: "Choose NODE" }, ...asOptions(names)];

function isInitialDeposit(row) {
  return row.entry_type === "APPROPRIATION" && normalizeCode(row.memo).startsWith(INITIAL_DEPOSIT_MARKER);
}

export const ledgerMemo = (row) => String(row.memo ?? "").replace(/^\[INITIAL DEPOSIT\]\s*/i, "");
export const toLedgerEntry = (entry) => entry.entry_type === "INITIAL_DEPOSIT" ? { ...entry, entry_type: "APPROPRIATION", memo: `${INITIAL_DEPOSIT_MARKER} ${entry.memo}` } : entry;

export function getReferenceLabel(entryType) {
  return entryType === "CREDIT" ? "Withdrawal ID" : "Purchase ID";
}

export function getEntryLabel(row) {
  if (isInitialDeposit(row)) return "INITIAL DEPOSIT";
  return { ACTUAL: "CASH BALANCE", CREDIT: "WITHDRAWAL", ENCUMBRANCE: "HOLD", LIQUIDATION: "HOLD RELEASED" }[row.entry_type] ?? row.entry_type;
}

const commitmentMapKey = (row) => JSON.stringify([
  normalizeCode(row.fund_code),
  String(row.division ?? "").trim(),
  String(row.object_code ?? "").trim(),
  String(row.ref_id ?? "").trim()
]);

function summarizeFunds(rows) {
  const totals = rows.reduce((total, row) => {
    total.totalEncumbered += row.encumbered;
    if (row.actuals !== undefined) {
      total.totalActuals += row.actuals;
      total.totalAvailable += row.available;
    }
    return total;
  }, { totalEncumbered: 0, totalActuals: 0, totalAvailable: 0 });
  for (const key of Object.keys(totals)) totals[key] = dollars(cents(totals[key]));
  return totals;
}

export function getOpenCommitments(rows) {
  const commitments = new Map();
  for (const row of rows) {
    if (!["ENCUMBRANCE", "LIQUIDATION", "PURCHASE"].includes(row.entry_type) || !row.ref_id) continue;
    const key = commitmentMapKey(row);
    const commitment = commitments.get(key) || { ...row, amountCents: 0 };
    commitment.amountCents += row.entry_type === "ENCUMBRANCE" ? cents(row.amount) : -cents(row.amount);
    commitments.set(key, commitment);
  }
  return [...commitments.values()]
    .filter((item) => item.amountCents > 0)
    .map(({ amountCents: value, ...item }) => ({ ...item, open_amount: dollars(value) }));
}

function fundStatus(availableCents, heldRatio) {
  if (availableCents < 0) return "OVER COMMITTED";
  if (availableCents === 0) return "FULLY COMMITTED";
  return heldRatio >= 0.75 ? "NEAR LIMIT" : "AVAILABLE";
}

function summarizeFund([fund, history]) {
  const openCommitments = getOpenCommitments(history);
  const heldCents = openCommitments.reduce((sum, item) => sum + cents(item.open_amount), 0);
  const initialIndex = history.findIndex(isInitialDeposit);
  const ownerNode = String(history[initialIndex]?.division ?? "").trim();
  const nodes = ownerNode ? [ownerNode] : [...new Set(openCommitments.map((item) => String(item.division ?? "").trim()).filter(Boolean))].sort(compareText);
  const summary = { fund_code: fund, node: nodes.join(", "), encumbered: dollars(heldCents) };
  if (initialIndex < 0) return { ...summary, status: "NO INITIAL DEPOSIT" };

  const balanceIndex = Math.max(initialIndex, history.findLastIndex((row) => row.entry_type === "ACTUAL"));
  const cashCents = history.slice(balanceIndex + 1).reduce((total, row) => {
    if (["PURCHASE", "CREDIT"].includes(row.entry_type)) return total - cents(row.amount);
    return row.entry_type === "DEPOSIT" ? total + cents(row.amount) : total;
  }, cents(history[balanceIndex].amount));
  const availableCents = cashCents - heldCents;
  return { ...summary, actuals: dollars(cashCents), available: dollars(availableCents), status: fundStatus(availableCents, heldCents / cashCents) };
}

export function aggregateBudgetRows(rows) {
  const summary = [...Map.groupBy(rows, (row) => normalizeCode(row.fund_code))].map(summarizeFund).sort((a, b) => compareText(a.fund_code, b.fund_code));
  return { rows: summary, ...summarizeFunds(summary) };
}

export function filterBudgetSummary(summary, fundCode) {
  const selectedFund = normalizeCode(fundCode);
  if (!selectedFund) return summary;

  const rows = summary.rows.filter((row) => row.fund_code === selectedFund);
  return { rows, ...summarizeFunds(rows) };
}

export function getAuditTrail(rows, fundCode) {
  const fund = normalizeCode(fundCode);
  return rows.filter((row) => normalizeCode(row.fund_code) === fund);
}

export function validateLedgerBatch(entries, existing, activeNodeNames) {
  const errors = [];
  const failAt = (index) => (message) => errors.push(`Row ${entries[index].row ?? index + 1}: ${message}`);
  const normalized = entries.map(({ row, ...entry }) => ({
    ...entry,
    fiscal_year: Number(entry.fiscal_year),
    fund_code: normalizeCode(entry.fund_code),
    division: String(entry.division || "").trim(),
    object_code: String(entry.object_code || "").trim(),
    ref_id: String(entry.ref_id || "").trim() || null,
    entry_type: normalizeCode(entry.entry_type),
    amount: Number(entry.amount),
    memo: String(entry.memo || "").trim() || null
  }));
  const existingFunds = new Set(existing.map((row) => normalizeCode(row.fund_code)));
  const existingInitialFunds = new Set(existing.filter(isInitialDeposit).map((row) => normalizeCode(row.fund_code)));
  const initialFunds = new Set(existingInitialFunds);
  const batchActionsByFund = new Map();
  for (const { fund_code: fund } of normalized) batchActionsByFund.set(fund, (batchActionsByFund.get(fund) ?? 0) + 1);

  normalized.forEach((entry, index) => {
    const fail = failAt(index);
    const { fund_code: fund, entry_type: type, amount } = entry;
    if (!Number.isInteger(entry.fiscal_year) || entry.fiscal_year < 1900 || entry.fiscal_year > 9999) fail("enter a valid fiscal year.");
    if (!fund) fail("enter a fund.");
    if (!ENTRY_TYPES.has(type)) fail("choose a valid budget action.");
    if (!Number.isFinite(amount) || amount < 0 || (amount === 0 && !["ACTUAL", "INITIAL_DEPOSIT"].includes(type))) fail("enter a valid non-negative amount.");
    if (Number.isFinite(amount) && dollars(cents(amount)) !== amount) fail("amounts must use no more than two decimal places.");
    if (!entry.memo) fail("enter a reason for the audit log.");

    if (PURCHASE_ACTIONS.has(type) || type === "INITIAL_DEPOSIT") {
      if (!entry.division) fail(type === "INITIAL_DEPOSIT" ? "choose the NODE this fund belongs to." : "NODE is required for a purchase action.");
      else if (!activeNodeNames.includes(entry.division)) fail("choose an active NODE.");
    }
    if (PURCHASE_ACTIONS.has(type)) {
      if (!entry.object_code) fail("OBJCODE is required for a purchase action.");
      if (!entry.ref_id) fail("a Purchase ID is required for a purchase action.");
    }

    if (type === "INITIAL_DEPOSIT") {
      if (initialFunds.has(fund)) {
        fail(`an initial deposit already exists for fund ${fund}. It cannot be changed or replaced.`);
      } else if (existingFunds.has(fund)) {
        fail(`the initial deposit must be the first ledger entry for fund ${fund}.`);
      } else {
        initialFunds.add(fund);
      }
    } else if (!existingInitialFunds.has(fund)) {
      fail("post the fund's initial deposit in a separate batch before recording other activity.");
    }
  });

  const openingFunds = new Map(aggregateBudgetRows(existing).rows
    .filter((row) => row.actuals !== undefined)
    .map((row) => [row.fund_code, { cash: cents(row.actuals), commitments: new Map() }]));
  for (const item of getOpenCommitments(existing)) {
    openingFunds.get(normalizeCode(item.fund_code))?.commitments.set(commitmentMapKey(item), cents(item.open_amount));
  }

  normalized.forEach((entry, index) => {
    const fail = failAt(index);
    const { fund_code: fund, entry_type: type } = entry;
    const state = openingFunds.get(fund);
    if (!state || type === "INITIAL_DEPOSIT") return;
    const key = commitmentMapKey(entry);
    const amount = cents(entry.amount);

    if (type === "ACTUAL") {
      if (batchActionsByFund.get(fund) > 1) fail("record a cash balance by itself for this fund so the ledger order is unambiguous.");
      state.cash = amount;
      return;
    }
    const encumbered = [...state.commitments.values()].reduce((sum, value) => sum + value, 0);
    const available = state.cash - encumbered;
    const openAmount = state.commitments.get(key) || 0;
    const heldAmountApplied = type === "PURCHASE" ? Math.min(amount, openAmount) : 0;
    if (["ENCUMBRANCE", "PURCHASE", "CREDIT"].includes(type) && amount > available + heldAmountApplied) {
      fail(type === "CREDIT" ? "withdrawal exceeds the fund's available balance." : "amount exceeds the fund's available balance.");
    }
    if (type === "ENCUMBRANCE") {
      state.commitments.set(key, openAmount + amount);
    } else if (type === "LIQUIDATION") {
      if (amount > openAmount) fail(`release exceeds the open hold for Purchase ID ${entry.ref_id}.`);
      else state.commitments.set(key, openAmount - amount);
    } else if (type === "PURCHASE") {
      state.commitments.set(key, openAmount - heldAmountApplied);
      state.cash -= amount;
    } else if (type === "CREDIT") {
      state.cash -= amount;
    } else if (type === "DEPOSIT") {
      state.cash += amount;
    }
  });

  return { valid: errors.length === 0, errors, entries: normalized };
}
