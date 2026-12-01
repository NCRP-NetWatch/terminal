import { button, cell, element, emptyRow, statusCell } from "../../ui/dom.js";
import { createControl } from "../../ui/fields.js";
import { firstRow, unwrap } from "../../db.js";
import { getWorldDateTimePresentation } from "../../rules/dates.js";
import { formatCents } from "../../rules/format.js";

const ACTION_NAMES = { ENCUMBRANCE: "Hold funds", PURCHASE: "Record paid purchase" };
const STATUS_TONES = { PENDING: "warning", APPROVED: "case", REJECTED: "danger", WITHDRAWN: "neutral" };
const NOTE_FIELD = { name: "review_note", className: "field-search", maxLength: 500, placeholder: "Optional review note" };

export function createPurchaseRequests({ bodyEl, messageEl, getSupabaseClient, getAgentName, getUserId, isFinanceUser, notifyPosted }) {
  const say = (text) => { messageEl.textContent = text; };
  const rpc = (name, args) => unwrap(getSupabaseClient().rpc(name, args));

  function renderRequest(request) {
    const row = element("tr");
    const reasonCell = cell(request.memo || "");
    const reviewer = request.reviewed_by !== request.requested_by && getAgentName(request.reviewed_by);
    if (reviewer || request.review_note) reasonCell.append(element("small", "", `${reviewer ? `Reviewed by ${reviewer}` : "Review"}${request.review_note ? `: ${request.review_note}` : ""}`));

    const status = statusCell(request.status, STATUS_TONES[request.status]);
    const pending = request.status === "PENDING";
    if (isFinanceUser() && pending) {
      const note = createControl(NOTE_FIELD, { label: `Review note for ${request.purchase_id}` });
      const actions = element("div", "button-row");
      for (const [decision, label] of [["APPROVED", "Approve"], ["REJECTED", "Reject"]]) {
        const decide = button(label, () => void review(request, decision, note, decide));
        actions.append(decide);
      }
      reasonCell.append(note);
      status.append(actions);
    } else if (pending && request.requested_by === getUserId()) {
      const withdraw = button("Withdraw", () => void withdrawRequest(request, withdraw));
      status.append(element("div", "button-row", withdraw));
    }

    row.append(
      cell(getWorldDateTimePresentation(request.submitted_at)?.label ?? "Unknown date"),
      cell(getAgentName(request.requested_by) || "Unnamed agent"),
      cell(`${request.purchase_id} · ${ACTION_NAMES[request.entry_type] ?? request.entry_type}`),
      cell(`${request.fund_code} / ${request.division || "NODE"}`),
      cell(request.object_code),
      cell(formatCents(request.amount)),
      reasonCell,
      status
    );
    return row;
  }

  function render(requests) {
    if (requests.length) return bodyEl.replaceChildren(...requests.map(renderRequest));
    emptyRow(bodyEl, "No budget requests recorded.");
  }

  async function load() {
    const requests = await unwrap(getSupabaseClient()
      .from("command_budget_purchase_requests")
      .select("id,purchase_id,fund_code,division,object_code,entry_type,amount,memo,requested_by,status,submitted_at,review_note,reviewed_by")
      .order("submitted_at", { ascending: false })) || [];
    render(requests.sort((a, b) => (b.status === "PENDING") - (a.status === "PENDING")));
  }

  async function review(request, decision, noteInput, decisionButton) {
    if (!isFinanceUser()) return;
    const approved = decision === "APPROVED";
    decisionButton.disabled = true;
    say(approved ? "Approving budget request…" : "Rejecting budget request…");
    try {
      const result = firstRow(await rpc("review_command_purchase_request", { p_request_id: request.id, p_decision: decision, p_note: noteInput.value.trim() || null }));
      const notice = approved ? await notifyPosted(result?.posted_ledger_entry_id) : "";
      await load();
      say(approved ? `Budget request ${request.purchase_id} approved and posted.${notice}` : `Budget request ${request.purchase_id} rejected.`);
    } catch (error) {
      say(`Could not ${approved ? "approve" : "reject"} the budget request. ${error.message || "Try again."}`);
      decisionButton.disabled = false;
    }
  }

  async function withdrawRequest(request, withdrawButton) {
    withdrawButton.disabled = true;
    say("Withdrawing budget request…");
    try {
      await rpc("withdraw_command_purchase_request", { p_request_id: request.id });
      await load();
      say(`Budget request ${request.purchase_id} withdrawn.`);
    } catch (error) {
      say(`Could not withdraw the budget request. ${error.message || "Try again."}`);
      withdrawButton.disabled = false;
    }
  }

  return { load, clear: () => bodyEl.replaceChildren() };
}
