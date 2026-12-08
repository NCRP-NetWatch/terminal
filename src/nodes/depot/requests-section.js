import { button, cell, compose, element, fillRows, part } from "../../ui/dom.js";
import { decisionCell, isPending, reviewCell, submittedCell } from "../../ui/requests.js";
import { REQUEST_VIEWS, describeRequest, mayHold, modelUnits, requesterName } from "../../rules/armory.js";
import { openIssueForm } from "./issue-form.js";
import { itemLink, ledgerItem, orderLink } from "./item-fields.js";
import { openOrderForm } from "./order-form.js";
import { createStockSection } from "./stock-section.js";

export function createRequestsSection(context) {
  const { rootEl, data, rpc, canManage, getAccess, openItem, openOrder } = context;
  const listEl = part(rootEl, "list");
  const countOf = (status) => data.requests.filter((request) => request.status === status).length;

  const section = createStockSection({
    ...context,
    noun: "requests",
    views: REQUEST_VIEWS,
    search: "Search item, agent, or reason…",
    searchFields: (request) => [request.item_name, request.item_serial, request.kind, request.requester_name, request.requester_rank, request.reason, request.review_note],
    getRows: () => data.requests,
    stats: () => [["Pending", countOf("PENDING")], ["Approved", countOf("APPROVED")], ["Rejected", countOf("REJECTED")]],
    draw: (shown, emptyText) => fillRows(listEl, shown.map(requestRow), emptyText)
  });

  function requestRow(request) {
    const item = data.items.find((entry) => entry.id === request.item_id);
    const order = data.orders.find((entry) => entry.id === request.order_id);
    const actions = !isPending(request) ? [] : canManage() && request.requested_by !== getAccess().userId ? [["Approve", approve], ["Reject", openReject]] : [["Withdraw", openWithdraw]];
    const requester = cell(requesterName(request));
    requester.append(element("small", "", request.requester_rank ?? "No rank assigned"));
    const decision = decisionCell(request.status, ...actions.map(([text, act]) => button(text, () => act(request, item))));
    if (order) decision.append(compose("small", "", orderLink(order, openOrder)));
    const row = element("tr");
    row.append(
      ledgerItem(request.item_name, request.item_category, itemLink(item, request.item_name, openItem), request.item_serial && `SN ${request.item_serial}`),
      cell(request.kind),
      requester,
      reviewCell(request.reason, request.reviewer_name, request.review_note),
      submittedCell(request),
      decision
    );
    return row;
  }

  function approve(request, item) {
    if (request.kind === "REPAIR") return openOrderForm({ section, data, rpc, item });
    const free = modelUnits(data.items, request.item_name).filter((unit) => !unit.assigned_to).sort((a, b) => (b.id === request.item_id) - (a.id === request.item_id) || a.orders.length - b.orders.length);
    if (!free.length) return section.setStatus(`No ${request.item_name} in the depot. It can be issued once one is returned.`);
    const people = data.assignees.filter((person) => person.user_id === request.requested_by);
    const units = free.filter((unit) => people.some((person) => mayHold(data.ranks, person.rank, unit)));
    if (!units.length) return section.setStatus(`${requesterName(request)} no longer has the rank for this item.`);
    openIssueForm({ section, rpc, units, people, holder: request.requested_by, reason: request.reason });
  }

  const openClose = (request, change) => section.openChange(request.item_name, {
    code: describeRequest(request).toUpperCase(),
    run: ({ reason }) => rpc("armory_request_close", { p_request_id: request.id, p_note: reason ?? null }),
    ...change
  });
  const openReject = (request) => openClose(request, { submitLabel: "Reject request", note: `${requesterName(request)} sees the reason.`, done: () => `Request from ${requesterName(request)} rejected.` });
  const openWithdraw = (request) => openClose(request, { submitLabel: "Withdraw request", note: "Withdraw this request? It stays on record as withdrawn.", reasonLabel: null, done: () => `Request for ${request.item_name} withdrawn.` });

  return {
    ...section,
    focusSelected: () => listEl.querySelector("button")?.focus(),
    reveal: () => section.showAll("pending")
  };
}
