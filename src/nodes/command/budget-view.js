import { cell, element, linkButton, part, statList, statusCell, toned } from "../../ui/dom.js";
import { formatCents, formatList, plural, sortByControl, textMatcher } from "../../rules/format.js";
import { filterBudgetSummary, getAuditTrail, getEntryLabel, getReferenceLabel, isInitialDeposit, ledgerMemo } from "../../rules/budget.js";

const BUDGET_TONES = {
  "OVER COMMITTED": "danger",
  "NEAR LIMIT": "warning",
  "FULLY COMMITTED": "warning",
  AVAILABLE: "case",
  "NO INITIAL DEPOSIT": "neutral"
};

export function createBudgetView({ rootEl, dialog, getLedgerRows, getBudgetSummary, getPurchaseRecords, getAgentName }) {
  const bodyEl = part(rootEl, "budget-body");
  const statusEl = part(rootEl, "budget-status");
  const fundFilter = part(rootEl, "budget-fund");
  const search = part(rootEl, "budget-search");
  const sort = part(rootEl, "budget-sort");
  const totals = part(rootEl, "budget-totals");

  function toAuditNote(row) {
    const location = [row.division, row.object_code].filter(Boolean).join(" / ");
    const reference = row.ref_id ? `${getReferenceLabel(row.entry_type).toUpperCase()} ${row.ref_id}` : "";
    const records = getPurchaseRecords(row.ref_id);
    return {
      title: `${getEntryLabel(row)} — ${formatCents(row.amount)}`,
      text: ledgerMemo(row) || "No reason recorded.",
      addedAt: row.created_at,
      author: getAgentName(row.recorded_by) || (isInitialDeposit(row) && !row.recorded_by ? "SYSTEM" : "Unknown agent"),
      meta: [`FY ${row.fiscal_year}`, location, reference, records.length && `Paid for ${formatList(records)}`].filter(Boolean).join(" · ")
    };
  }

  function openAudit(fundCode) {
    dialog.open({
      kicker: "COMMAND // BUDGET AUDIT",
      title: `FUND ${fundCode}`,
      blocks: [{ type: "notes", notes: getAuditTrail(getLedgerRows(), fundCode).map(toAuditNote), emptyText: "No ledger entries recorded." }]
    });
  }

  function render() {
    const result = filterBudgetSummary(getBudgetSummary(), fundFilter.value);
    statList([
      { label: "Cash Balance", value: formatCents(result.totalActuals) },
      { label: "Held Funds", value: formatCents(result.totalEncumbered) },
      { label: "Available Funds", value: formatCents(result.totalAvailable) }
    ], totals);
    const matches = textMatcher(search.value);
    const shown = sortByControl(result.rows.filter((row) => matches([`${row.fund_code} ${row.node}`])), sort.value, { numericFields: ["available"] });

    bodyEl.replaceChildren(...shown.map((row) => {
      const tone = BUDGET_TONES[row.status];
      const tr = toned(element("tr"), tone);
      tr.append(
        cell(linkButton(row.fund_code, `View budget history for fund ${row.fund_code}`, () => openAudit(row.fund_code))),
        cell(row.node || "—"),
        cell(row.actuals === undefined ? "—" : formatCents(row.actuals)),
        cell(formatCents(row.encumbered)),
        cell(row.available === undefined ? "—" : formatCents(row.available)),
        statusCell(row.status, tone)
      );
      return tr;
    }));
    statusEl.textContent = `${plural(shown.length, "fund")} shown.`;
  }

  for (const control of [fundFilter, search, sort]) control.addEventListener("input", render);

  return { render };
}
