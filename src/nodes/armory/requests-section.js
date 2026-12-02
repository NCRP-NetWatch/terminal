import { button, cell, compose, element, emptyRow, itemVisual, linkButton, part } from "../../ui/dom.js";
import { decisionCell, reviewCell } from "../../ui/requests.js";
import { getWorldDateTimePresentation } from "../../rules/dates.js";
import { REQUEST_VIEWS, armoryImageOf, describeOrder, describeRequest, isPending, mayHold, withSerial } from "../../rules/armory.js";
import { openIssueForm } from "./issue-form.js";
import { itemIcon } from "./item-fields.js";
import { modelUnits, openOrderForm } from "./order-form.js";
import { createStockSection } from "./stock-section.js";

export function createRequestsSection({ data, rpc, openItem, openOrder, ...context }) {
  const listEl = part(context.rootEl, "list");
  const nameOf = (request) => request.requester_name ?? "Unnamed agent";
  const countOf = (status) => data.requests.filter((request) => request.status === status).length;

  const section = createStockSection({
    ...context,
    data,
    rpc,
    noun: "requests",
    views: REQUEST_VIEWS,
    search: "Search item, agent, or reason…",
    searchFields: (request) => [request.item_name, request.item_serial, request.kind, request.requester_name, request.requester_rank, request.reason, request.review_note],
    getRows: () => data.requests,
    stats: () => [["Pending", countOf("PENDING")], ["Approved", countOf("APPROVED")], ["Rejected", countOf("REJECTED")]],
    draw: (shown, emptyText) => shown.length ? listEl.replaceChildren(...shown.map(requestRow)) : emptyRow(listEl, emptyText)
  });

  function requestRow(request) {
    const item = data.items.find((entry) => entry.id === request.item_id);
    const order = data.orders.find((entry) => entry.id === request.order_id);
    const actions = !isPending(request) ? [] : context.canManage() && request.requested_by !== context.getAccess().userId ? [["Approve", approve], ["Reject", openReject]] : [["Withdraw", openWithdraw]];
    const name = compose("div", "ledger-name", element("strong", "", item ? linkButton(request.item_name, `Open the record for ${withSerial(item.name, item.serial)}`, () => openItem(item)) : request.item_name), request.item_serial && element("small", "", `SN ${request.item_serial}`));
    const requester = cell(nameOf(request));
    requester.append(element("small", "", request.requester_rank ?? "No rank assigned"));
    const decision = decisionCell(request.status, ...actions.map(([text, act]) => button(text, () => act(request, item))));
    if (order) decision.append(compose("small", "", linkButton(describeOrder(order), `Open ${describeOrder(order)}`, () => openOrder(order))));
    const row = element("tr");
    row.append(
      cell(compose("div", "ledger-item", itemVisual({ image: armoryImageOf(request.item_name), icon: itemIcon(request.item_category) }), name)),
      cell(request.kind),
      requester,
      reviewCell(request.reason, request.reviewer_name, request.review_note),
      cell(getWorldDateTimePresentation(request.submitted_at)?.label ?? "Unknown date"),
      decision
    );
    return row;
  }

  function approve(request, item) {
    if (request.kind === "REPAIR") return openOrderForm({ section, data, rpc, item });
    const units = modelUnits(data, request.item_name).filter((unit) => !unit.assigned_to).sort((a, b) => (b.id === request.item_id) - (a.id === request.item_id) || a.orders.length - b.orders.length);
    if (!units.length) return section.setStatus(`No ${request.item_name} in the armory. It can be issued once one is returned.`);
    const people = data.assignees.filter((person) => person.user_id === request.requested_by && mayHold(data.ranks, person.rank, units[0]));
    if (!people.length) return section.setStatus(`${nameOf(request)} no longer has the rank for this item.`);
    openIssueForm({ section, rpc, units, people, holder: request.requested_by, reason: request.reason });
  }

  const openClose = (request, change) => section.openChange(request.item_name, {
    code: describeRequest(request).toUpperCase(),
    run: ({ reason }) => rpc("armory_request_close", { p_request_id: request.id, p_note: reason ?? null }),
    ...change
  });
  const openReject = (request) => openClose(request, { submitLabel: "Reject request", note: `${nameOf(request)} sees the reason.`, done: () => `Request from ${nameOf(request)} rejected.` });
  const openWithdraw = (request) => openClose(request, { submitLabel: "Withdraw request", note: "Withdraw this request? It stays on record as withdrawn.", reasonLabel: null, done: () => `Request for ${request.item_name} withdrawn.` });

  return {
    ...section,
    focusSelected: () => listEl.querySelector("button")?.focus(),
    reveal: () => section.showAll("pending")
  };
}
