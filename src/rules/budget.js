import { getWorldDateSortValue } from "./dates.js";
import { compareText, normalizeCode } from "./format.js";

const ENTRY_TYPES = new Set(["INITIAL_DEPOSIT", "ACTUAL", "DEPOSIT", "ENCUMBRANCE", "LIQUIDATION", "PURCHASE", "CREDIT"]);
const PURCHASE_ACTIONS = new Set(["ENCUMBRANCE", "LIQUIDATION", "PURCHASE", "CREDIT"]);
function cents(amount) {
  const source = String(amount ?? "").trim();
  const match = source.match(/^([+-]?)(\d+)(?:\.(\d*))?$/);
  if (match) {
    const fraction = match[3] ?? "";
    let result = BigInt(match[2]) * 100n + BigInt((fraction + "00").slice(0, 2));
    if (fraction[2] >= "5") result += 1n;
    if (match[1] === "-") result *= -1n;
    return Number(result);
  }
  const numeric = Number(amount);
  return Number.isFinite(numeric) ? Math.round((numeric + Number.EPSILON) * 100) : 0;
}
const dollars = (amount) => amount / 100;
const amountCents = (row) => Number.isFinite(Number(row.amount)) ? cents(row.amount) : 0;
const asRows = (rows) => Array.isArray(rows) ? rows : [];
const INITIAL_DEPOSIT_MARKER = "[INITIAL DEPOSIT]";
export const OBJECT_CODES = Object.freeze(["EQUIPMENT", "MEDIA", "SERVICES", "VEHICLES", "WEAPONS", "OTHER"]);

export function isInitialDeposit(row) {
  return row.entry_type === "APPROPRIATION" && normalizeCode(row.memo).startsWith(INITIAL_DEPOSIT_MARKER);
}

export function getReferenceLabel(entryType) {
  return entryType === "CREDIT" ? "Withdrawal ID" : "Purchase ID";
}

export function getEntryLabel(row) {
  if (isInitialDeposit(row)) return "INITIAL DEPOSIT";
  return { ACTUAL: "CASH BALANCE", CREDIT: "WITHDRAW MONEY", LIQUIDATION: "HOLD RELEASED" }[row.entry_type] ?? row.entry_type;
}

export function findFundOwnerNode(rows, fundCode) {
  const fund = normalizeCode(fundCode);
  return rows.find((row) => isInitialDeposit(row) && normalizeCode(row.fund_code) === fund)?.division || "";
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
      total.fundedEncumbered = (total.fundedEncumbered ?? Number.NaN) + row.encumbered;
      total.totalAvailable += row.available;
    }
    return total;
  }, { totalEncumbered: 0, totalActuals: 0, totalAvailable: 0 });
  for (const key of Object.keys(totals)) totals[key] = dollars(cents(totals[key]));
  return totals;
}

export function getOpenCommitments(rows) {
  const entries = asRows(rows);
  const commitments = new Map();
  const legacyPairs = new Map();
  for (const row of entries) {
    if (!["LIQUIDATION", "PURCHASE"].includes(row.entry_type) || !row.ref_id || !row.created_at) continue;
    const amount = amountCents(row);
    const pairKey = JSON.stringify([commitmentMapKey(row), String(row.created_at), amount]);
    const counts = legacyPairs.get(pairKey) || { liquidation: 0, purchase: 0, amount };
    counts[row.entry_type === "LIQUIDATION" ? "liquidation" : "purchase"] += 1;
    legacyPairs.set(pairKey, counts);
  }

  for (const row of entries) {
    if (!["ENCUMBRANCE", "LIQUIDATION", "PURCHASE"].includes(row.entry_type) || !row.ref_id) continue;
    const key = commitmentMapKey(row);
    const commitment = commitments.get(key) || { ...row, amountCents: 0 };
    commitment.amountCents += row.entry_type === "ENCUMBRANCE" ? amountCents(row) : -amountCents(row);
    commitments.set(key, commitment);
  }
  for (const [pairKey, counts] of legacyPairs) {
    const pairedAmount = Math.min(counts.liquidation, counts.purchase) * counts.amount;
    if (!pairedAmount) continue;
    const commitment = commitments.get(JSON.parse(pairKey)[0]);
    if (commitment) commitment.amountCents += pairedAmount;
  }
  return [...commitments.values()]
    .filter((item) => item.amountCents > 0)
    .map(({ amountCents: value, ...item }) => ({ ...item, open_amount: dollars(value) }));
}

function rowTime(row, index) {
  return getWorldDateSortValue(row.created_at) ?? Number.MAX_SAFE_INTEGER + index;
}

function compareLedgerRows(a, b) {
  const timeOrder = a.time - b.time;
  if (timeOrder) return timeOrder;
  const leftId = String(a.row.id ?? a.index).toLowerCase();
  const rightId = String(b.row.id ?? b.index).toLowerCase();
  return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
}

function fundStatus(availableCents, heldRatio) {
  if (availableCents < 0) return "OVER COMMITTED";
  if (availableCents === 0) return "FULLY COMMITTED";
  return heldRatio >= 0.75 ? "NEAR LIMIT" : "AVAILABLE";
}

export function aggregateBudgetRows(rows, { fundCode } = {}) {
  const histories = new Map();
  for (const [index, row] of asRows(rows).entries()) {
    const fund = normalizeCode(row.fund_code);
    if (!fund) continue;
    if (!histories.has(fund)) histories.set(fund, []);
    histories.get(fund).push({ row, index, time: rowTime(row, index) });
  }
  const selectedFund = normalizeCode(fundCode);
  const summary = [];

  for (const [fund, indexedHistory] of histories) {
    if (selectedFund && fund !== selectedFund) continue;
    const history = indexedHistory.sort(compareLedgerRows).map(({ row }) => row);
    const initialIndex = history.findIndex(isInitialDeposit);
    const initialDeposit = history[initialIndex];
    const hasInitialDeposit = initialIndex >= 0;
    const balanceIndex = Math.max(initialIndex, history.findLastIndex((row) => row.entry_type === "ACTUAL"));
    const actualsCents = hasInitialDeposit
      ? history.slice(balanceIndex + 1).reduce((total, row) => {
        if (["PURCHASE", "CREDIT"].includes(row.entry_type)) return total - amountCents(row);
        if (row.entry_type === "DEPOSIT") return total + amountCents(row);
        return total;
      }, amountCents(history[balanceIndex]))
      : undefined;
    const openCommitments = getOpenCommitments(history);
    const encumberedCents = openCommitments.reduce((sum, item) => sum + cents(item.open_amount), 0);
    const ownerNode = String(initialDeposit?.division ?? "").trim();
    const nodes = ownerNode
      ? [ownerNode]
      : [...new Set(openCommitments.map((item) => String(item.division ?? "").trim()).filter(Boolean))].sort(compareText);
    const availableCents = hasInitialDeposit ? actualsCents - encumberedCents : undefined;
    const heldRatio = hasInitialDeposit && actualsCents > 0 ? encumberedCents / actualsCents : undefined;

    summary.push({
      fund_code: fund,
      node: nodes.join(", "),
      encumbered: dollars(encumberedCents),
      actuals: hasInitialDeposit ? dollars(actualsCents) : undefined,
      available: hasInitialDeposit ? dollars(availableCents) : undefined,
      status: hasInitialDeposit ? fundStatus(availableCents, heldRatio) : "NO INITIAL DEPOSIT"
    });
  }

  summary.sort((a, b) => compareText(a.fund_code, b.fund_code));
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
  const time = (row) => getWorldDateSortValue(row.created_at) ?? Number.MAX_SAFE_INTEGER;
  return asRows(rows)
    .filter((row) => normalizeCode(row.fund_code) === fund)
    .sort((a, b) => time(a) - time(b) || String(a.id || "").localeCompare(String(b.id || "")));
}

export function validateLedgerBatch(entries, existingRows = [], activeNodeNames = []) {
  const existing = asRows(existingRows);
  const errors = [];
  const normalized = asRows(entries).map((entry) => ({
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
  const newInitialFunds = new Set();
  const actualFundsInBatch = new Set();
  const activeNodes = new Set(activeNodeNames.map((node) => String(node).toUpperCase()));
  const batchActionsByFund = new Map();
  for (const { fund_code: fund } of normalized) batchActionsByFund.set(fund, (batchActionsByFund.get(fund) ?? 0) + 1);

  normalized.forEach((entry, index) => {
    const fail = (message) => errors.push(`Row ${index + 1}: ${message}`);
    const { fund_code: fund, entry_type: type, amount } = entry;
    if (!Number.isInteger(entry.fiscal_year) || entry.fiscal_year < 1900 || entry.fiscal_year > 9999) fail("enter a valid fiscal year.");
    if (!fund) fail("fund is required.");
    if (!ENTRY_TYPES.has(type)) fail("choose a valid budget action.");
    if (!Number.isFinite(amount) || amount < 0 || (amount === 0 && !["ACTUAL", "INITIAL_DEPOSIT"].includes(type))) fail("enter a valid non-negative amount.");
    if (Number.isFinite(amount) && Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) fail("amounts must use no more than two decimal places.");
    if (!entry.memo) fail("enter a reason for the audit log.");

    if (PURCHASE_ACTIONS.has(type)) {
      if (!entry.division) fail("NODE is required for a purchase action.");
      if (!entry.object_code) fail("OBJCODE is required for a purchase action.");
      if (!entry.ref_id) fail("a Purchase ID is required for a purchase action.");
      if (activeNodes.size && !activeNodes.has(entry.division.toUpperCase())) fail("choose an active NODE.");
    }

    if (type === "INITIAL_DEPOSIT") {
      if (initialFunds.has(fund)) {
        fail(`an initial deposit already exists for fund ${fund}. It cannot be changed or replaced.`);
      } else if (existingFunds.has(fund)) {
        fail(`the initial deposit must be the first ledger entry for fund ${fund}.`);
      } else {
        initialFunds.add(fund);
        newInitialFunds.add(fund);
      }
    } else if (!existingInitialFunds.has(fund) || newInitialFunds.has(fund)) {
      fail("post the fund's initial deposit in a separate batch before recording other activity.");
    }

    if (type === "ACTUAL") {
      if (actualFundsInBatch.has(fund)) fail("set the actual balance once per fund in each batch.");
      actualFundsInBatch.add(fund);
    }
  });

  const openingFunds = new Map(aggregateBudgetRows(existing).rows
    .filter((row) => row.actuals !== undefined)
    .map((row) => [row.fund_code, { cash: cents(row.actuals), commitments: new Map() }]));
  for (const item of getOpenCommitments(existing)) {
    openingFunds.get(normalizeCode(item.fund_code))?.commitments.set(commitmentMapKey(item), cents(item.open_amount));
  }

  normalized.forEach((entry, index) => {
    const fail = (message) => errors.push(`Row ${index + 1}: ${message}`);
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
      if (amount > openAmount) fail(`release exceeds the open amount for Purchase ID ${entry.ref_id}.`);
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
