import { getWorldDateSortValue } from "../dates.js";
import { compareText, normalizeCode } from "../format.js";

const ENTRY_TYPES = new Set(["INITIAL_DEPOSIT", "ACTUAL", "DEPOSIT", "ENCUMBRANCE", "LIQUIDATION", "PURCHASE", "CREDIT"]);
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

const commitmentKey = (row) => [
  normalizeCode(row.fund_code),
  String(row.division ?? "").trim(),
  String(row.object_code ?? "").trim(),
  String(row.ref_id ?? "").trim()
];

const commitmentMapKey = (row) => JSON.stringify(commitmentKey(row));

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
  const commitments = new Map();
  const legacyPairs = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!["LIQUIDATION", "PURCHASE"].includes(row.entry_type) || !row.ref_id || !row.created_at) continue;
    const pairKey = JSON.stringify([
      commitmentMapKey(row),
      String(row.created_at),
      amountCents(row)
    ]);
    const counts = legacyPairs.get(pairKey) || { liquidation: 0, purchase: 0, amount: amountCents(row) };
    if (row.entry_type === "LIQUIDATION") counts.liquidation += 1;
    else counts.purchase += 1;
    legacyPairs.set(pairKey, counts);
  }

  for (const row of Array.isArray(rows) ? rows : []) {
    if (!["ENCUMBRANCE", "LIQUIDATION", "PURCHASE"].includes(row.entry_type) || !row.ref_id) continue;
    const key = commitmentMapKey(row);
    const commitment = commitments.get(key) || { ...row, amountCents: 0 };
    if (row.entry_type === "ENCUMBRANCE") commitment.amountCents += amountCents(row);
    else commitment.amountCents -= amountCents(row);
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
  const value = getWorldDateSortValue(row.created_at);
  return value ?? Number.MAX_SAFE_INTEGER + index;
}

function compareLedgerRows(a, b) {
  const timeOrder = a.time - b.time;
  if (timeOrder) return timeOrder;
  const leftId = String(a.row.id ?? a.index).toLowerCase();
  const rightId = String(b.row.id ?? b.index).toLowerCase();
  return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
}

export function aggregateBudgetRows(rows, { fundCode } = {}) {
  const entries = Array.isArray(rows) ? rows : [];
  const histories = new Map();
  for (const [index, row] of entries.entries()) {
    const fund = normalizeCode(row.fund_code);
    if (!fund) continue;
    const history = histories.get(fund) ?? [];
    history.push({ row, index, time: rowTime(row, index) });
    histories.set(fund, history);
  }
  const selectedFund = fundCode === undefined || fundCode === ""
    ? undefined
    : normalizeCode(fundCode);
  const summary = [];

  for (const [fund, indexedHistory] of histories) {
    if (selectedFund && fund !== selectedFund) continue;
    indexedHistory.sort(compareLedgerRows);
    const history = indexedHistory.map(({ row }) => row);
    const initialDeposit = history.find(isInitialDeposit);
    const hasInitialDeposit = Boolean(initialDeposit);
    const initialIndex = initialDeposit ? history.indexOf(initialDeposit) : -1;
    let actualEntry;
    if (initialDeposit) {
      for (let index = initialIndex + 1; index < history.length; index += 1) {
        if (history[index].entry_type === "ACTUAL") actualEntry = history[index];
      }
    }
    const balanceEntry = actualEntry || initialDeposit;
    const balanceIndex = balanceEntry ? history.indexOf(balanceEntry) : -1;
    const actualsCents = hasInitialDeposit
      ? amountCents(balanceEntry) + history.slice(balanceIndex + 1).reduce((total, row) => {
        if (["PURCHASE", "CREDIT"].includes(row.entry_type)) return total - amountCents(row);
        if (row.entry_type === "DEPOSIT") return total + amountCents(row);
        return total;
      }, 0)
      : undefined;
    const openCommitments = getOpenCommitments(history);
    const encumberedCents = openCommitments.reduce((sum, item) => sum + cents(item.open_amount), 0);
    const ownerNode = String(initialDeposit?.division ?? "").trim();
    const nodes = ownerNode
      ? [ownerNode]
      : [...new Set(openCommitments.map((item) => String(item.division ?? "").trim()).filter(Boolean))].sort(compareText);
    const availableCents = hasInitialDeposit ? actualsCents - encumberedCents : undefined;
    const heldRatio = hasInitialDeposit && actualsCents > 0
      ? encumberedCents / actualsCents
      : undefined;
    let status = "NO INITIAL DEPOSIT";
    if (hasInitialDeposit) {
      if (availableCents < 0) status = "OVER COMMITTED";
      else if (availableCents === 0) status = "FULLY COMMITTED";
      else if (heldRatio >= 0.75) status = "NEAR LIMIT";
      else status = "AVAILABLE";
    }

    summary.push({
      fund_code: fund,
      node: nodes.join(", "),
      encumbered: dollars(encumberedCents),
      actuals: actualsCents === undefined ? undefined : dollars(actualsCents),
      available: availableCents === undefined ? undefined : dollars(availableCents),
      status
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

export function getAuditTrail(rows, { fiscalYear, fundCode, division, objectCode, purchaseId } = {}) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => {
      if (fiscalYear !== undefined && Number(row.fiscal_year) !== Number(fiscalYear)) return false;
      if (fundCode !== undefined && normalizeCode(row.fund_code) !== normalizeCode(fundCode)) return false;
      if (purchaseId !== undefined) return row.ref_id === purchaseId;
      return (division === undefined || row.division === division)
        && (objectCode === undefined || row.object_code === objectCode);
    })
    .slice()
    .sort((a, b) => (getWorldDateSortValue(a.created_at) ?? Number.MAX_SAFE_INTEGER)
      - (getWorldDateSortValue(b.created_at) ?? Number.MAX_SAFE_INTEGER)
      || String(a.id || "").localeCompare(String(b.id || "")));
}

export function validateLedgerBatch(entries, existingRows = [], activeNodeNames = []) {
  const errors = [];
  const normalized = (Array.isArray(entries) ? entries : []).map((entry) => ({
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
  const existingInitialFunds = new Set((Array.isArray(existingRows) ? existingRows : [])
    .filter(isInitialDeposit)
    .map((row) => normalizeCode(row.fund_code)));
  const initialFunds = new Set(existingInitialFunds);
  const newInitialFunds = new Set();
  const actualFundsInBatch = new Set();

  normalized.forEach((entry, index) => {
    const number = index + 1;
    if (!Number.isInteger(entry.fiscal_year) || entry.fiscal_year < 1900 || entry.fiscal_year > 9999) errors.push("Row " + number + ": enter a valid fiscal year.");
    if (!entry.fund_code) errors.push("Row " + number + ": fund is required.");
    if (!ENTRY_TYPES.has(entry.entry_type)) errors.push("Row " + number + ": choose a valid budget action.");
    if (!Number.isFinite(entry.amount) || entry.amount < 0 || (entry.amount === 0 && !["ACTUAL", "INITIAL_DEPOSIT"].includes(entry.entry_type))) errors.push("Row " + number + ": enter a valid non-negative amount.");
    if (Number.isFinite(entry.amount) && Math.abs(entry.amount * 100 - Math.round(entry.amount * 100)) > 0.000001) errors.push("Row " + number + ": amounts must use no more than two decimal places.");
    if (!entry.memo) errors.push("Row " + number + ": enter a reason for the audit log.");

    if (["ENCUMBRANCE", "LIQUIDATION", "PURCHASE", "CREDIT"].includes(entry.entry_type)) {
      if (!entry.division) errors.push("Row " + number + ": NODE is required for a purchase action.");
      if (!entry.object_code) errors.push("Row " + number + ": OBJCODE is required for a purchase action.");
      if (!entry.ref_id) errors.push("Row " + number + ": a Purchase ID is required for a purchase action.");
      if (activeNodeNames.length && !activeNodeNames.some((node) => String(node).toUpperCase() === entry.division.toUpperCase())) {
        errors.push("Row " + number + ": choose an active NODE.");
      }
    }

    if (entry.entry_type === "INITIAL_DEPOSIT") {
      if (initialFunds.has(entry.fund_code)) {
        errors.push("Row " + number + ": an initial deposit already exists for fund " + entry.fund_code + ". It cannot be changed or replaced.");
      } else if ((Array.isArray(existingRows) ? existingRows : []).some((row) => normalizeCode(row.fund_code) === entry.fund_code)) {
        errors.push("Row " + number + ": the initial deposit must be the first ledger entry for fund " + entry.fund_code + ".");
      } else {
        initialFunds.add(entry.fund_code);
        newInitialFunds.add(entry.fund_code);
      }
    }

    if (entry.entry_type !== "INITIAL_DEPOSIT" && (!existingInitialFunds.has(entry.fund_code) || newInitialFunds.has(entry.fund_code))) {
      errors.push("Row " + number + ": post the fund's initial deposit in a separate batch before recording other activity.");
    }

    if (entry.entry_type === "ACTUAL") {
      if (actualFundsInBatch.has(entry.fund_code)) errors.push("Row " + number + ": set the actual balance once per fund in each batch.");
      actualFundsInBatch.add(entry.fund_code);
    }
  });

  const openingFunds = new Map(aggregateBudgetRows(existingRows).rows
    .filter((row) => row.actuals !== undefined)
    .map((row) => [row.fund_code, { cash: cents(row.actuals), commitments: new Map() }]));
  for (const item of getOpenCommitments(existingRows)) {
    const fund = normalizeCode(item.fund_code);
    const state = openingFunds.get(fund);
    if (state) state.commitments.set(commitmentMapKey(item), cents(item.open_amount));
  }

  const actualFundRows = new Map();
  normalized.forEach((entry) => {
    if (entry.entry_type === "ACTUAL") actualFundRows.set(entry.fund_code, (actualFundRows.get(entry.fund_code) || 0) + 1);
  });

  const batchActionsByFund = new Map();
  normalized.forEach((entry) => batchActionsByFund.set(entry.fund_code, (batchActionsByFund.get(entry.fund_code) || 0) + 1));

  normalized.forEach((entry, index) => {
    const number = index + 1;
    const state = openingFunds.get(entry.fund_code);
    if (!state || entry.entry_type === "INITIAL_DEPOSIT") return;
    const key = commitmentMapKey(entry);
    const amount = cents(entry.amount);
    const encumbered = [...state.commitments.values()].reduce((sum, value) => sum + value, 0);
    const available = state.cash - encumbered;

    if (entry.entry_type === "ACTUAL") {
      if ((actualFundRows.get(entry.fund_code) || 0) > 1 || batchActionsByFund.get(entry.fund_code) > 1) {
        errors.push("Row " + number + ": record a cash balance by itself for this fund so the ledger order is unambiguous.");
      }
      state.cash = amount;
      return;
    }
    const openAmount = state.commitments.get(key) || 0;
    const heldAmountApplied = entry.entry_type === "PURCHASE" ? Math.min(amount, openAmount) : 0;
    if (["ENCUMBRANCE", "PURCHASE", "CREDIT"].includes(entry.entry_type) && amount > available + heldAmountApplied) {
      errors.push(entry.entry_type === "CREDIT"
        ? "Row " + number + ": withdrawal exceeds the fund's available balance."
        : "Row " + number + ": amount exceeds the fund's available balance.");
    }
    if (entry.entry_type === "ENCUMBRANCE") {
      state.commitments.set(key, (state.commitments.get(key) || 0) + amount);
    } else if (entry.entry_type === "LIQUIDATION") {
      const amountOpen = state.commitments.get(key) || 0;
      if (amount > amountOpen) {
        errors.push("Row " + number + ": release exceeds the open amount for Purchase ID " + entry.ref_id + ".");
      } else {
        state.commitments.set(key, amountOpen - amount);
      }
    } else if (entry.entry_type === "PURCHASE") {
      state.commitments.set(key, openAmount - heldAmountApplied);
      state.cash -= amount;
    } else if (entry.entry_type === "CREDIT") {
      state.cash -= amount;
    } else if (entry.entry_type === "DEPOSIT") {
      state.cash += amount;
    }
  });

  return { valid: errors.length === 0, errors, entries: normalized };
}
