import { cell, element, linkButton, part, statList, toned } from "../../ui/dom.js";
import { normalizeCode, plural, sortByControl } from "../../rules/format.js";
import { filterBudgetSummary, getAuditTrail, getEntryLabel, getReferenceLabel, isInitialDeposit } from "../../rules/budget.js";

const BUDGET_TONES = {
  "OVER COMMITTED": "danger",
  "NEAR LIMIT": "warning",
  "FULLY COMMITTED": "warning",
  AVAILABLE: "case",
  "NO INITIAL DEPOSIT": "neutral"
};

export function createBudgetView({ rootEl, dialog, getLedgerRows, getBudgetSummary, getAgentName, formatAmount }) {
  const bodyEl = part(rootEl, "budget-body");
  const statusEl = part(rootEl, "budget-status");
  const fundFilter = part(rootEl, "budget-fund");
  const search = part(rootEl, "budget-search");
  const sort = part(rootEl, "budget-sort");
  const totals = part(rootEl, "budget-totals");
  let filtered = { base: undefined, key: undefined, summary: undefined };

  function getFilteredSummary() {
    const base = getBudgetSummary();
    const key = normalizeCode(fundFilter.value);
    if (!key) return base;
    if (filtered.base !== base || filtered.key !== key) filtered = { base, key, summary: filterBudgetSummary(base, key) };
    return filtered.summary;
  }

  function toAuditNote(row) {
    const location = [row.division, row.object_code].filter(Boolean).join(" / ");
    const reference = row.ref_id ? `${getReferenceLabel(row.entry_type).toUpperCase()} ${row.ref_id}` : "";
    return {
      title: `${getEntryLabel(row)} — ${formatAmount(Number(row.amount))}`,
      text: (row.memo || "").replace(/^\[INITIAL DEPOSIT\]\s*/i, "") || "No reason recorded.",
      addedAt: row.created_at,
      author: getAgentName(row.recorded_by) || (isInitialDeposit(row) && !row.recorded_by ? "SYSTEM" : "Unknown agent"),
      meta: [`FY ${row.fiscal_year}`, location, reference].filter(Boolean).join(" · ")
    };
  }

  function openAudit(fundCode) {
    dialog.open({
      kicker: "COMMAND // BUDGET AUDIT",
      title: `FUND ${fundCode}`,
      blocks: [{ type: "notes", notes: getAuditTrail(getLedgerRows(), fundCode).map(toAuditNote), emptyText: "No audit entries found." }]
    });
  }

  function render() {
    const result = getFilteredSummary();
    statList([
      { label: "Held Funds", value: formatAmount(result.totalEncumbered) },
      { label: "Gross Balance", value: formatAmount(result.totalActuals) },
      { label: "Available", value: formatAmount(result.totalAvailable) }
    ], totals);
    const query = search.value.trim().toLocaleLowerCase();
    const matches = result.rows.filter((row) => [row.fund_code, row.node].join(" ").toLocaleLowerCase().includes(query));
    const shown = sortByControl(matches, sort.value, { numericFields: ["available"] });

    bodyEl.replaceChildren(...shown.map((row) => {
      const tone = BUDGET_TONES[row.status];
      const tr = toned(element("tr"), tone);
      const fundCell = element("td");
      fundCell.append(linkButton(row.fund_code, `View budget history for fund ${row.fund_code}`, () => openAudit(row.fund_code)));
      tr.append(
        fundCell,
        cell(row.node || "—"),
        cell(row.actuals === undefined ? "—" : formatAmount(row.actuals)),
        cell(formatAmount(row.encumbered)),
        cell(row.available === undefined ? "—" : formatAmount(row.available)),
        toned(cell(row.status, tone && "status-tone"), tone)
      );
      return tr;
    }));
    statusEl.textContent = `${plural(shown.length, "fund")} shown.`;
  }

  for (const control of [fundFilter, search, sort]) control.addEventListener("input", render);

  return { render };
}
