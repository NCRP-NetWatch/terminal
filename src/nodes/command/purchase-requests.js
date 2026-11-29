import { button, cell, element } from "../../ui/dom.js";
import { createControl } from "../../ui/fields.js";
import { firstRow, unwrap } from "../../db.js";
import { getWorldDatePresentation } from "../../rules/dates.js";

const ACTION_NAMES = { ENCUMBRANCE: "Hold funds", PURCHASE: "Record paid purchase" };
const NOTE_FIELD = { name: "review_note", className: "field-search", maxLength: 500, placeholder: "Optional review note" };

export function createPurchaseRequests({ bodyEl, messageEl, getSupabaseClient, getAgentName, isFinanceUser, formatAmount, notifyPosted }) {
  function renderRequest(request) {
    const row = element("tr");
    const reasonCell = cell(request.memo || "");
    if (request.review_note) reasonCell.append(element("small", "", `Review: ${request.review_note}`));

    const statusCell = cell("");
    statusCell.append(element("strong", "", request.status));
    if (isFinanceUser() && request.status === "PENDING") {
      const note = createControl(NOTE_FIELD, { label: `Review note for ${request.purchase_id}` });
      const actions = element("div", "button-row");
      for (const [decision, label] of [["APPROVED", "Approve"], ["REJECTED", "Reject"]]) {
        const decide = button(label, () => void review(request, decision, note, decide));
        actions.append(decide);
      }
      reasonCell.append(note);
      statusCell.append(actions);
    }

    row.append(
      cell(getWorldDatePresentation(request.submitted_at)?.label || "Unknown date"),
      cell(getAgentName(request.requested_by) || "Unnamed agent"),
      cell(`${request.purchase_id} · ${ACTION_NAMES[request.entry_type] ?? request.entry_type}`),
      cell(`${request.fund_code} / ${request.division || "NODE"}`),
      cell(request.object_code),
      cell(formatAmount(Number(request.amount))),
      reasonCell,
      statusCell
    );
    return row;
  }

  function render(requests) {
    if (requests.length) {
      bodyEl.replaceChildren(...requests.map(renderRequest));
      return;
    }
    const empty = cell("No budget requests.");
    empty.colSpan = bodyEl.closest("table").tHead.rows[0].cells.length;
    const row = element("tr");
    row.append(empty);
    bodyEl.replaceChildren(row);
  }

  async function load() {
    render(await unwrap(getSupabaseClient()
      .from("command_budget_purchase_requests")
      .select("id,purchase_id,fiscal_year,fund_code,division,object_code,entry_type,amount,memo,requested_by,status,submitted_at,reviewed_by,reviewed_at,review_note,ledger_entry_id")
      .order("submitted_at", { ascending: false })) || []);
  }

  async function review(request, decision, noteInput, decisionButton) {
    if (!isFinanceUser()) return;
    const approved = decision === "APPROVED";
    decisionButton.disabled = true;
    messageEl.textContent = approved ? "Approving budget request…" : "Rejecting budget request…";
    try {
      const result = firstRow(await unwrap(getSupabaseClient().rpc("review_command_purchase_request", {
        p_request_id: request.id,
        p_decision: decision,
        p_note: noteInput.value.trim() || null
      })));
      const notified = !approved || await notifyPosted(result?.posted_ledger_entry_id);
      await load();
      messageEl.textContent = approved
        ? `Budget request ${request.purchase_id} approved and added to the budget ledger.${notified ? "" : " Discord notification could not be sent."}`
        : `Budget request ${request.purchase_id} rejected.`;
    } catch (error) {
      messageEl.textContent = `Could not ${decision.toLowerCase()} the request. ${error.message || "Try again."}`;
      decisionButton.disabled = false;
    }
  }

  return {
    load,
    clear() {
      bodyEl.replaceChildren();
    }
  };
}
