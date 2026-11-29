import { getWorldDatePresentation } from "../dates.js";
import { button, cell, element } from "../dom.js";

const ACTION_NAMES = { ENCUMBRANCE: "Hold funds", PURCHASE: "Record paid purchase" };

export function createPurchaseRequests({
  bodyEl,
  messageEl,
  getSupabaseClient,
  getAgentName,
  isFinanceUser,
  formatAmount,
  notifyBudget,
  reloadLedger
}) {
  function renderRequest(request) {
    const row = element("tr");
    row.append(
      cell(getWorldDatePresentation(request.submitted_at)?.label || "Unknown date"),
      cell(getAgentName(request.requested_by) || "Unnamed agent"),
      cell(`${request.purchase_id} · ${ACTION_NAMES[request.entry_type] ?? request.entry_type}`),
      cell(`${request.fund_code} / ${request.division || "NODE"}`),
      cell(request.object_code),
      cell(formatAmount(Number(request.amount)))
    );

    const reasonCell = cell(request.memo || "");
    if (request.review_note) reasonCell.append(element("small", "", `Review: ${request.review_note}`));

    const statusCell = cell("");
    statusCell.append(element("strong", "", request.status));
    if (isFinanceUser() && request.status === "PENDING") {
      const note = element("input", "field-search");
      note.name = "review_note";
      note.autocomplete = "off";
      note.maxLength = 500;
      note.placeholder = "Optional review note";
      note.setAttribute("aria-label", `Review note for ${request.purchase_id}`);
      const approve = button("Approve", () => void review(request, "APPROVED", note, approve));
      const reject = button("Reject", () => void review(request, "REJECTED", note, reject));
      const actions = element("div", "button-row");
      actions.append(approve, reject);
      reasonCell.append(note);
      statusCell.append(actions);
    }

    row.append(reasonCell, statusCell);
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
    const { data, error } = await getSupabaseClient()
      .from("command_budget_purchase_requests")
      .select("id,purchase_id,fiscal_year,fund_code,division,object_code,entry_type,amount,memo,requested_by,status,submitted_at,reviewed_by,reviewed_at,review_note,ledger_entry_id")
      .order("submitted_at", { ascending: false });
    if (error) throw error;
    render(data || []);
  }

  async function review(request, decision, noteInput, decisionButton) {
    if (!isFinanceUser()) return;
    decisionButton.disabled = true;
    messageEl.textContent = decision === "APPROVED" ? "Approving budget request…" : "Rejecting budget request…";
    try {
      const { data, error } = await getSupabaseClient().rpc("review_command_purchase_request", {
        p_request_id: request.id,
        p_decision: decision,
        p_note: noteInput.value.trim() || null
      });
      if (error) throw error;

      const result = Array.isArray(data) ? data[0] : data;
      let notified = true;
      if (decision === "APPROVED" && result?.posted_ledger_entry_id) {
        notified = await notifyBudget([result.posted_ledger_entry_id]);
        await reloadLedger();
      }
      await load();
      messageEl.textContent = decision === "APPROVED"
        ? `Budget request ${request.purchase_id} approved and added to the budget ledger.${notified ? "" : " Discord notification could not be sent."}`
        : `Budget request ${request.purchase_id} rejected.`;
    } catch (error) {
      messageEl.textContent = `Could not ${decision.toLowerCase()} the request. ${error.message || "Try again."}`;
      decisionButton.disabled = false;
    }
  }

  return { load };
}
