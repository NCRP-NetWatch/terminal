import { actionBar, codedPick, part, recordHead, stage } from "../../ui/dom.js";
import { createDecisions, isPending, requestStatus } from "../../ui/requests.js";
import { reloadIfRefused } from "../../db.js";
import { createPicker, keepRecord } from "../../ui/navigation.js";
import { documentSheet, passage } from "../../ui/markdown.js";
import { REQUEST_VIEWS, categoryName, mayHold, modelUnits, requesterName, viewCounts } from "../../rules/armory.js";
import { getWorldDateLabel, getWorldDateTimeLabel } from "../../rules/dates.js";
import { groupByChoice, titleCase } from "../../rules/format.js";
import { openIssueForm } from "./issue-form.js";
import { itemLink, orderLink, thumbnail } from "./item-fields.js";
import { openOrderForm } from "./order-form.js";
import { createStockSection } from "../../ui/stock-section.js";

const STATUSES = REQUEST_VIEWS.slice(1).map(({ value, label }) => ({ value: value.toUpperCase(), label }));

export function createRequestsSection(context) {
  const { rootEl, data, rpc, images, canManage, getAccess, openItem, openOrder, personnel } = context;
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const decisions = createDecisions();
  const picker = createPicker({ keyOf: (request) => request.id, nameOf: (request) => `Request for ${request.item_name}`, onPick: renderRequest });
  const isOwn = (request) => request.requested_by === getAccess().userId;

  const section = createStockSection({
    ...context,
    noun: "requests",
    views: REQUEST_VIEWS,
    searchFields: (request) => [request.item_name, request.item_serial, request.kind, request.requester_name, request.requester_rank, request.reason, request.review_note],
    getRows: () => data.requests,
    stats: (rows) => viewCounts(REQUEST_VIEWS.slice(1, 4), rows),
    draw: (shown, emptyText) => picker.drawList(listEl, { groups: groupByChoice(STATUSES, shown), entry: requestEntry, emptyText })
  });

  const requestEntry = (request) => codedPick({ title: request.item_name, detail: [requesterName(request), getWorldDateLabel(request.submitted_at)].join(" · "), code: request.kind, tone: requestStatus(request).tone });

  function renderRequest(request) {
    detailEl.hidden = !request;
    if (!request) return;
    const item = data.items.find((entry) => entry.id === request.item_id);
    const order = data.orders.find((entry) => entry.id === request.order_id);
    detailEl.replaceChildren(
      recordHead({ icon: "requests", kicker: `DEPOT // ${request.kind} REQUEST`, title: itemLink(item, request.item_name, openItem), code: request.item_serial && `SN ${request.item_serial}`, meta: `Submitted ${getWorldDateTimeLabel(request.submitted_at)}`, mark: requestStatus(request) }),
      ...actionBar(isOwn(request) && isPending(request) ? [["Withdraw", () => void close(request, null, `Request for ${request.item_name} withdrawn.`).catch((error) => section.setStatus(`Could not withdraw the request. ${error.message}`))]] : []),
      documentSheet({
        key: "depot-request",
        label: "REQUEST",
        facts: [
          { term: "Requester", description: personnel.link(request.requested_by, request.requester_name, requesterName(request)) },
          { term: "Rank", description: request.requester_rank ?? "No rank assigned" },
          { term: "Category", description: titleCase(categoryName(request.item_category)) },
          ...(order ? [{ term: "Work order", description: orderLink(order, openOrder) }] : [])
        ],
        more: [stage({ visual: thumbnail(images, { id: request.model_id, category: request.item_category, name: request.item_name }), variant: "plan" })],
        main: [
          ...passage("REASON", request.reason),
          ...decisions.draw(request, {
            placeholder: `Reason for a rejection, given to ${requesterName(request)}`,
            reviewer: request.reviewer_name,
            decides: canManage() && !isOwn(request),
            approve: () => approve(request, item),
            reject: (note, clear) => close(request, note, `Request from ${requesterName(request)} rejected.`, clear)
          })
        ]
      })
    );
  }

  function approve(request, item) {
    if (request.kind === "REPAIR") return openOrderForm({ section, data, rpc, item });
    const free = modelUnits(data.items, request.model_id).filter((unit) => !unit.assigned_to).sort((a, b) => (b.id === request.item_id) - (a.id === request.item_id) || a.orders.length - b.orders.length);
    if (!free.length) return `No ${request.item_name} in the depot. It can be issued once one is returned.`;
    const people = data.assignees.filter((person) => person.user_id === request.requested_by);
    const units = free.filter((unit) => people.some((person) => mayHold(data.ranks, person.rank, unit)));
    if (!units.length) return `${requesterName(request)} no longer has the rank for this item.`;
    openIssueForm({ section, data, rpc, units, people, holder: request.requested_by, reason: request.reason });
  }

  async function close(request, note, done, onSaved) {
    await rpc("armory_request_close", { p_request_id: request.id, p_note: note }).catch(reloadIfRefused(context.refresh));
    onSaved?.();
    await section.settle(done);
  }

  keepRecord(rootEl, picker, (id) => {
    section.showAll();
    picker.select(id);
  });
  return {
    ...section,
    reset() {
      decisions.reset();
      section.reset();
    }
  };
}
