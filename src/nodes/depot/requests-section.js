import { button, cell, compose, element, fillRows, part } from "../../ui/dom.js";
import { decisionCell, isPending, reviewCell, reviewNote, submittedCell } from "../../ui/requests.js";
import { REQUEST_VIEWS, mayHold, modelUnits, requesterName, viewCounts } from "../../rules/armory.js";
import { openIssueForm } from "./issue-form.js";
import { itemLink, ledgerItem, orderLink, thumbnail } from "./item-fields.js";
import { openOrderForm } from "./order-form.js";
import { createStockSection } from "../../ui/stock-section.js";

export function createRequestsSection(context) {
  const { rootEl, data, rpc, images, canManage, getAccess, openItem, openOrder, personnel } = context;
  const listEl = part(rootEl, "list");

  const section = createStockSection({
    ...context,
    noun: "requests",
    views: REQUEST_VIEWS,
    searchFields: (request) => [request.item_name, request.item_serial, request.kind, request.requester_name, request.requester_rank, request.reason, request.review_note],
    getRows: () => data.requests,
    stats: (rows) => viewCounts(REQUEST_VIEWS.slice(1, 4), rows),
    draw: (shown, emptyText) => fillRows(listEl, shown.map(requestRow), emptyText)
  });

  function requestRow(request) {
    const item = data.items.find((entry) => entry.id === request.item_id);
    const order = data.orders.find((entry) => entry.id === request.order_id);
    const own = request.requested_by === getAccess().userId;
    const note = isPending(request) && canManage() && !own && reviewNote("Reason for a rejection", `Reason for rejecting the request from ${requesterName(request)}`);
    const rejectEl = button("Reject", () => void reject(request, note, rejectEl));
    const withdrawEl = button("Withdraw", () => void close(request, withdrawEl, ["Withdrawing", "withdraw"], null, `Request for ${request.item_name} withdrawn.`));
    const actions = note ? [button("Approve", () => approve(request, item)), rejectEl] : own && isPending(request) ? [withdrawEl] : [];
    const requester = cell(personnel.link(request.requested_by, request.requester_name, requesterName(request)));
    requester.append(element("small", "", request.requester_rank ?? "No rank assigned"));
    const decision = decisionCell(request.status, ...actions);
    if (order) decision.append(compose("small", "", orderLink(order, openOrder)));
    const row = element("tr");
    row.append(
      ledgerItem(thumbnail(images, { id: request.model_id, category: request.item_category, name: request.item_name }), itemLink(item, request.item_name, openItem), request.item_serial && `SN ${request.item_serial}`),
      cell(request.kind),
      requester,
      reviewCell(request.reason, request.reviewer_name, request.review_note, note),
      submittedCell(request),
      decision
    );
    return row;
  }

  function approve(request, item) {
    if (request.kind === "REPAIR") return openOrderForm({ section, data, rpc, item });
    const free = modelUnits(data.items, request.model_id).filter((unit) => !unit.assigned_to).sort((a, b) => (b.id === request.item_id) - (a.id === request.item_id) || a.orders.length - b.orders.length);
    if (!free.length) return section.setStatus(`No ${request.item_name} in the depot. It can be issued once one is returned.`);
    const people = data.assignees.filter((person) => person.user_id === request.requested_by);
    const units = free.filter((unit) => people.some((person) => mayHold(data.ranks, person.rank, unit)));
    if (!units.length) return section.setStatus(`${requesterName(request)} no longer has the rank for this item.`);
    openIssueForm({ section, data, rpc, units, people, holder: request.requested_by, reason: request.reason });
  }

  const close = (request, control, verb, note, done) => section.decide(control, verb, () => rpc("armory_request_close", { p_request_id: request.id, p_note: note }), done);

  function reject(request, noteInput, control) {
    const reason = noteInput.value.trim();
    if (reason) return close(request, control, ["Rejecting", "reject"], reason, `Request from ${requesterName(request)} rejected.`);
    section.setStatus(`Enter the reason for the rejection. It is given to ${requesterName(request)} (SOP G.1.1).`);
    noteInput.focus();
  }

  return {
    ...section,
    focusSelected: () => listEl.querySelector("button")?.focus(),
    reveal: () => section.showAll("pending")
  };
}
