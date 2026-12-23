import { actionBar, blockHeading, codedPick, compose, element, listOr, part, sheetHead, stage, tagList } from "../../ui/dom.js";
import { sendEach } from "../../db.js";
import { createPicker } from "../../ui/navigation.js";
import { documentSheet, passage } from "../../ui/markdown.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { agentLabel, formatCount } from "../../rules/format.js";
import { ORDER_KINDS, ORDER_VIEWS, holderLabel, isBuild, isOpen, modelKey, modelUnits, orderCode, orderTitle, serialLabel, viewCounts, withCount, withSerial } from "../../rules/armory.js";
import { itemArgs, itemFields, itemLink, pip, serialsField, serialsOf, placeOf, thumbnail } from "./item-fields.js";
import { openOrderForm, orderArgs, orderFields } from "./order-form.js";
import { createStockSection, wholeNumber } from "../../ui/stock-section.js";

const STATUS = {
  OPEN: { label: "Open", tone: "warning" },
  COMPLETED: { label: "Completed", tone: "case", outcome: "Outcome" },
  CANCELLED: { label: "Cancelled", tone: "neutral", outcome: "Reason" }
};

export function createOrdersSection(context) {
  const { rootEl, data, rpc, canManage, getAccess, openItem } = context;
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const orders = createPicker({ keyOf: (order) => order.id, onPick: renderOrder });

  const section = createStockSection({
    ...context,
    noun: "work orders",
    views: ORDER_VIEWS,
    search: "Search order, item, work, or agent…",
    searchFields: (order) => [orderCode(order), order.item_name, order.item_serial, order.purchase_id, order.details, order.outcome, order.assignee_name, order.opened_name, order.closed_name, ...order.parts.map((line) => line.name)],
    getRows: () => data.orders,
    stats: (rows) => viewCounts(ORDER_VIEWS.slice(0, 3), rows, getAccess().userId),
    draw(shown, emptyText) {
      orders.drawList(listEl, { groups: ORDER_KINDS.map((kind) => ({ ...kind, rows: shown.filter((order) => order.kind === kind.id) })).filter(({ rows }) => rows.length), entry: orderEntry, emptyText });
    },
    onAdd: () => openOrderForm({ section, data, rpc, onOpened: orders.select })
  });
  const openChange = (order, change) => section.openChange(order.units.length > 1 ? orderTitle(order) : withSerial(order.item_name, order.item_serial), { code: `${orderCode(order)} // ${order.kind}`, ...change });

  const orderEntry = (order) => codedPick({ title: orderTitle(order), detail: order.assignee_name ?? "Unassigned", code: orderCode(order), tone: STATUS[order.status].tone });

  function unit({ item_id: id, serial }) {
    const item = data.items.find((entry) => entry.id === id);
    const label = serialLabel({ serial });
    return compose("li", "", item && pip(item), item ? itemLink(item, label, openItem) : element("span", "", label), element("b", "", item ? holderLabel(item) : "Not on record"));
  }

  function component(line) {
    return compose("li", "", thumbnail(line.name, data.parts.find((entry) => entry.id === line.part_id)?.category ?? "PART"), element("span", "", line.name), element("b", "", `×${formatCount(line.quantity)}`));
  }

  function renderOrder(order) {
    detailEl.hidden = !order;
    if (!order) return;
    const open = isOpen(order);
    const { label, tone, outcome } = STATUS[order.status];
    const several = order.units.length > 1;
    const item = data.items.find((entry) => entry.id === order.item_id);
    const reopens = isBuild(order) ? order.status === "CANCELLED" : item;
    const choices = !canManage() ? [] : open ? [["Parts", openParts], ["Complete", openComplete], ["Edit", openEdit], ["Cancel", openCancel]] : reopens ? [["Reopen", openReopen]] : [];
    detailEl.replaceChildren(
      sheetHead([orderCode(order), order.kind, several ? `${order.units.length} UNITS` : order.item_serial && `SN ${order.item_serial}`].filter(Boolean).join(" // "), several ? orderTitle(order) : itemLink(item, order.item_name, openItem), tagList([{ label, tone }])),
      ...actionBar(choices.map(([text, act]) => [text, () => act(order)])),
      documentSheet({
        key: "order-facts",
        label: "ORDER",
        facts: [
          { term: "Assigned to", description: order.assignee_name ?? "Unassigned" },
          ...section.purchaseRows(order.purchase_id),
          { term: "Opened", description: getWorldDateLabel(order.opened_at) },
          { term: "Opened by", description: agentLabel(order.opened_name) },
          ...(open ? [] : [{ term: "Closed", description: getWorldDateLabel(order.closed_at) }, { term: "Closed by", description: agentLabel(order.closed_name) }])
        ],
        more: [stage({ visual: thumbnail(order.item_name, order.item_category), variant: isBuild(order) && order.status !== "COMPLETED" ? "planned" : "plan" })],
        main: [
          ...passage("WORK", order.details),
          ...(several && item ? [blockHeading("UNITS"), compose("ul", "component-list", ...order.units.map(unit))] : []),
          blockHeading("PARTS ON THIS ORDER"),
          listOr(order.parts, (parts) => compose("ul", "component-list", ...parts.map(component)), "No parts added."),
          ...(open ? [] : passage(outcome.toUpperCase(), order.outcome))
        ]
      })
    );
  }

  function openParts(order) {
    const lines = order.parts.filter((line) => data.parts.some((entry) => entry.id === line.part_id));
    const onOrder = new Map(lines.map((line) => [line.part_id, line.quantity]));
    const parts = data.parts.filter((entry) => entry.quantity || onOrder.has(entry.id));
    if (!parts.length) return section.setStatus("No parts in stock.");
    openChange(order, {
      submitLabel: "Save parts",
      note: "Enter the total of each part on this order. An increase draws parts from stock, and a reduction or a removed row returns them.",
      reasonLabel: null,
      fields: [{
        name: "parts", label: "Parts on this order", type: "rows", whole: true, addLabel: "Add part", value: lines.map((line) => ({ part: line.part_id, quantity: line.quantity })),
        columns: [
          { name: "part", label: "Part", type: "select", required: true, options: [{ value: "", label: "Choose part" }, ...parts.map((entry) => ({ value: entry.id, label: `${entry.name} · ${formatCount(entry.quantity)} in stock` }))] },
          { name: "quantity", label: "Quantity", type: "number", min: 0, step: 1, required: true }
        ]
      }],
      async run({ parts: rows }) {
        const wanted = new Map([...onOrder.keys()].map((id) => [id, 0]));
        for (const { part: id, quantity } of rows) wanted.set(id, (wanted.get(id) ?? 0) + wholeNumber(quantity, 0));
        const changes = [...wanted].filter(([id, quantity]) => quantity !== (onOrder.get(id) ?? 0)).sort(([a, x], [b, y]) => (x - (onOrder.get(a) ?? 0)) - (y - (onOrder.get(b) ?? 0)));
        if (!changes.length) throw new Error("No changes to save.");
        await sendEach(rpc, "armory_order_set_part", changes.map(([id, quantity]) => ({ p_order_id: order.id, p_part_id: id, p_quantity: quantity })), (_, { p_part_id: id, p_quantity: quantity }) => onOrder.set(id, quantity));
      },
      done: () => `${orderCode(order)} parts updated.`
    });
  }

  function openComplete(order) {
    const build = isBuild(order);
    const count = order.units.length;
    const known = modelUnits(data.items, order.item_name)[0];
    const toField = (field) => field.name === "serial" && count > 1 ? serialsField(field, `up to ${count}`) : field;
    openChange(order, {
      submitLabel: "Complete order",
      note: [build ? `Adds the finished ${count > 1 ? "items" : "item"} to Armory or Garage.` : "", order.parts.length ? "The parts on this order are used up." : ""].filter(Boolean).join(" "),
      fields: build ? itemFields(data, { category: order.item_category, name: order.item_name, notes: known?.notes, minimum_rank: known?.minimum_rank }).filter(({ name }) => name !== "purchase_id").map(toField) : [],
      reasonLabel: "Outcome",
      run: (values) => rpc("armory_order_complete", {
        p_order_id: order.id,
        p_reason: values.reason,
        p_serials: build ? serialsOf(values.serial) : [],
        ...(build ? itemArgs(data, values) : {})
      }),
      done: ({ name, category }) => `${orderCode(order)} completed.${build ? ` ${withCount(name, count)} added to ${placeOf(category)}.` : ""}`
    });
  }

  function openEdit(order) {
    openChange(order, {
      submitLabel: "Save order",
      reasonLabel: null,
      fields: orderFields(data, order, data.items.filter((item) => modelKey(item.name) === modelKey(order.item_name) || order.units.some((entry) => entry.item_id === item.id))),
      run: async (values) => rpc("armory_order_update", { p_order_id: order.id, ...orderArgs(isBuild(order), values, order.units.map((entry) => entry.item_id)) }),
      done: () => `${orderCode(order)} updated.`
    });
  }

  function openCancel(order) {
    openChange(order, {
      submitLabel: "Cancel order",
      note: "Cancel this work order? It stays on record, marked as cancelled.",
      fields: order.parts.length ? [{ name: "parts", label: "Parts on this order", type: "select", options: [{ value: "return", label: "Return to stock" }, { value: "used", label: "Already used up" }] }] : [],
      run: ({ reason, parts }) => rpc("armory_order_cancel", { p_order_id: order.id, p_reason: reason, p_return_parts: parts !== "used" }),
      done: () => `${orderCode(order)} cancelled.`
    });
  }

  function openReopen(order) {
    openChange(order, {
      submitLabel: "Reopen order",
      note: `Reopen this ${order.status.toLowerCase()} work order? ${order.parts.length ? "Its parts stay on the order. " : ""}The earlier ${STATUS[order.status].outcome.toLowerCase()} stays in the depot log.`,
      run: async ({ reason }) => {
        await rpc("armory_order_reopen", { p_order_id: order.id, p_reason: reason });
        section.showAll("open");
      },
      done: () => `${orderCode(order)} reopened.`
    });
  }

  return {
    ...section,
    reveal(order) {
      section.showAll(isOpen(order) ? "open" : "all");
      orders.select(order.id);
    }
  };
}
