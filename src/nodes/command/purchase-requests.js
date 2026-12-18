import { button, cell, element, fillRows, writeTo } from "../../ui/dom.js";
import { createControl } from "../../ui/fields.js";
import { attempt } from "../../ui/forms.js";
import { decisionCell, isPending, reviewCell, submittedCell } from "../../ui/requests.js";
import { RELOAD_FAILED, readHistory, reloadIfRefused, reloaded } from "../../db.js";
import { formatCents, personLabel } from "../../rules/format.js";

const ACTION_NAMES = { ENCUMBRANCE: "Hold funds", PURCHASE: "Record paid purchase" };
const NOTE_FIELD = { name: "review_note", maxLength: 500, placeholder: "Optional review note" };

export function createPurchaseRequests({ bodyEl, messageEl, getSupabaseClient, rpc, getAgentName, getUserId, canPostBudget, reloadBudget, onLoad }) {
  let pending = 0;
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
      const note = createControl(NOTE_FIELD, { label: `Review note for ${request.purchase_id}` });
      for (const [decision, label] of [["APPROVED", "Approve"], ["REJECTED", "Reject"]]) {
        const decide = button(label, () => void review(request, decision, note, decide));
        actions.push(decide);
      }
      reasonCell.append(note);
    }

    row.append(
      submittedCell(request),
      cell(personLabel(getAgentName(request.requested_by))),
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
    const requests = await readHistory(getSupabaseClient().from("command_budget_purchase_requests"),
      "id,purchase_id,fund_code,division,object_code,entry_type,amount,memo,requested_by,status,submitted_at,review_note,reviewed_by", "submitted_at", false);
    if (id !== loadId) return;
    pending = requests.filter(isPending).length;
    fillRows(bodyEl, requests.sort((a, b) => isPending(b) - isPending(a)).map(renderRequest), "No budget requests recorded.");
    onLoad();
  }

  async function review(request, decision, noteInput, decisionButton) {
    const approved = decision === "APPROVED";
    if (!await attempt([decisionButton], say, approved ? "Approving budget request…" : "Rejecting budget request…", `Could not ${approved ? "approve" : "reject"} the budget request.`, () => rpc("review_command_purchase_request", { p_request_id: request.id, p_decision: decision, p_note: noteInput.value.trim() || null }).catch(reloadIfRefused(load)))) return;
    if (!await reloaded(load, approved && reloadBudget)) return say(RELOAD_FAILED);
    say(approved ? `Budget request ${request.purchase_id} approved and posted.` : `Budget request ${request.purchase_id} rejected.`);
  }

  async function withdrawRequest(request, withdrawButton) {
    if (!await attempt([withdrawButton], say, "Withdrawing budget request…", "Could not withdraw the budget request.", () => rpc("withdraw_command_purchase_request", { p_request_id: request.id }).catch(reloadIfRefused(load)))) return;
    say(await reloaded(load) ? `Budget request ${request.purchase_id} withdrawn.` : RELOAD_FAILED);
  }

  return {
    load,
    async count() {
      const id = loadId;
      const { count, error } = await getSupabaseClient().from("command_budget_purchase_requests")
        .select("id", { count: "exact", head: true }).eq("status", "PENDING");
      if (error) throw error;
      if (id === loadId) pending = count;
    },
    getPending: () => pending,
    clear() {
      loadId += 1;
      pending = 0;
      say("");
      bodyEl.replaceChildren();
    }
  };
}
