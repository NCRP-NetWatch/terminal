import { button, cell, element, fillRows } from "../../ui/dom.js";
import { createControl } from "../../ui/fields.js";
import { decisionCell, isPending, reviewCell, submittedCell } from "../../ui/requests.js";
import { RELOAD_FAILED, reloaded, unwrap } from "../../db.js";
import { formatCents } from "../../rules/format.js";

const ACTION_NAMES = { ENCUMBRANCE: "Hold funds", PURCHASE: "Record paid purchase" };
const NOTE_FIELD = { name: "review_note", maxLength: 500, placeholder: "Optional review note" };

export function createPurchaseRequests({ bodyEl, messageEl, getSupabaseClient, rpc, getAgentName, getUserId, isFinanceUser, notifyPosted, onLoad }) {
  let pending = [];
  const say = (text) => { messageEl.textContent = text; };

  function renderRequest(request) {
    const row = element("tr");
    const reasonCell = reviewCell(request.memo, request.reviewed_by !== request.requested_by && getAgentName(request.reviewed_by), request.review_note);
    const actions = [];
    if (isPending(request) && request.requested_by === getUserId()) {
      const withdraw = button("Withdraw", () => void withdrawRequest(request, withdraw));
      actions.push(withdraw);
    } else if (isPending(request) && isFinanceUser()) {
      const note = createControl(NOTE_FIELD, { label: `Review note for ${request.purchase_id}` });
      for (const [decision, label] of [["APPROVED", "Approve"], ["REJECTED", "Reject"]]) {
        const decide = button(label, () => void review(request, decision, note, decide));
        actions.push(decide);
      }
      reasonCell.append(note);
    }

    row.append(
      submittedCell(request),
      cell(getAgentName(request.requested_by) || "Unnamed agent"),
      cell(`${request.purchase_id} · ${ACTION_NAMES[request.entry_type] ?? request.entry_type}`),
      cell(`${request.fund_code} / ${request.division}`),
      cell(request.object_code),
      cell(formatCents(request.amount)),
      reasonCell,
      decisionCell(request.status, ...actions)
    );
    return row;
  }

  async function load() {
    const requests = await unwrap(getSupabaseClient()
      .from("command_budget_purchase_requests")
      .select("id,purchase_id,fund_code,division,object_code,entry_type,amount,memo,requested_by,status,submitted_at,review_note,reviewed_by")
      .order("submitted_at", { ascending: false }));
    pending = requests.filter(isPending);
    fillRows(bodyEl, requests.sort((a, b) => isPending(b) - isPending(a)).map(renderRequest), "No budget requests recorded.");
    onLoad();
  }

  async function review(request, decision, noteInput, decisionButton) {
    const approved = decision === "APPROVED";
    decisionButton.disabled = true;
    say(approved ? "Approving budget request…" : "Rejecting budget request…");
    let result;
    try {
      [result] = await rpc("review_command_purchase_request", { p_request_id: request.id, p_decision: decision, p_note: noteInput.value.trim() || null });
    } catch (error) {
      decisionButton.disabled = false;
      return say(`Could not ${approved ? "approve" : "reject"} the budget request. ${error.message || "Try again."}`);
    }
    const notice = approved ? await notifyPosted(result.posted_ledger_entry_id) : "";
    if (!await reloaded(load)) return say(RELOAD_FAILED);
    say(approved ? `Budget request ${request.purchase_id} approved and posted.${notice}` : `Budget request ${request.purchase_id} rejected.`);
  }

  async function withdrawRequest(request, withdrawButton) {
    withdrawButton.disabled = true;
    say("Withdrawing budget request…");
    try {
      await rpc("withdraw_command_purchase_request", { p_request_id: request.id });
    } catch (error) {
      withdrawButton.disabled = false;
      return say(`Could not withdraw the budget request. ${error.message || "Try again."}`);
    }
    say(await reloaded(load) ? `Budget request ${request.purchase_id} withdrawn.` : RELOAD_FAILED);
  }

  return {
    load,
    getPending: () => pending,
    clear() {
      pending = [];
      bodyEl.replaceChildren();
    }
  };
}
