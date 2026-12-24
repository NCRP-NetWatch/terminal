import { button, cell, element, fillRows, writeTo } from "../../ui/dom.js";
import { decide, decisionCell, isPending, reviewCell, reviewNote, submittedCell } from "../../ui/requests.js";
import { readHistory } from "../../db.js";
import { formatCents, personLabel } from "../../rules/format.js";

const ACTION_NAMES = { ENCUMBRANCE: "Hold funds", PURCHASE: "Record paid purchase" };

export function createPurchaseRequests({ bodyEl, messageEl, table, rpc, getAgentName, personnel, getUserId, canPostBudget, reloadBudget, onLoad }) {
  let pending;
  let loadId = 0;
  const say = writeTo(messageEl);

  function renderRequest(request) {
    const row = element("tr");
    const reasonCell = reviewCell(request.memo, request.reviewed_by !== request.requested_by && getAgentName(request.reviewed_by), request.review_note);
    const actions = [];
    if (isPending(request) && request.requested_by === getUserId()) {
      const withdraw = button("Withdraw", () => void withdrawRequest(request, withdraw));
      actions.push(withdraw);
    } else if (isPending(request) && canPostBudget()) {
      const note = reviewNote("Optional review note", `Review note for ${request.purchase_id}`);
      for (const [decision, label] of [["APPROVED", "Approve"], ["REJECTED", "Reject"]]) {
        const decide = button(label, () => void review(request, decision, note, decide));
        actions.push(decide);
      }
      reasonCell.append(note);
    }

    row.append(
      submittedCell(request),
      cell(personnel.link(request.requested_by, personLabel(getAgentName(request.requested_by)))),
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
    const id = ++loadId;
    const requests = await readHistory(table("command_budget_purchase_requests"),
      "id,purchase_id,fund_code,division,object_code,entry_type,amount,memo,requested_by,status,submitted_at,review_note,reviewed_by", "submitted_at", false);
    if (id !== loadId) return;
    pending = requests.filter(isPending).length;
    fillRows(bodyEl, requests.sort((a, b) => isPending(b) - isPending(a)).map(renderRequest), "No budget requests recorded.");
    onLoad();
  }

  const review = (request, decision, noteInput, control) => {
    const approved = decision === "APPROVED";
    return decide(control, {
      say, reload: () => Promise.all([load(), approved && reloadBudget()]), verb: approved ? ["Approving", "approve"] : ["Rejecting", "reject"],
      call: () => rpc("review_command_purchase_request", { p_request_id: request.id, p_decision: decision, p_note: noteInput.value.trim() || null }),
      done: approved ? `Budget request ${request.purchase_id} approved and posted.` : `Budget request ${request.purchase_id} rejected.`
    });
  };

  const withdrawRequest = (request, control) => decide(control, {
    say, reload: load, verb: ["Withdrawing", "withdraw"],
    call: () => rpc("withdraw_command_purchase_request", { p_request_id: request.id }),
    done: `Budget request ${request.purchase_id} withdrawn.`
  });

  return {
    load,
    getPending: () => pending,
    clear() {
      loadId += 1;
      pending = undefined;
      say("");
      bodyEl.replaceChildren();
    }
  };
}
