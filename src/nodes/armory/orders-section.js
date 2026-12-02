import { actionBar, button, compose, element, itemVisual, linkButton, part, readout, stage, tagList, toned } from "../../ui/dom.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { formatCount } from "../../rules/format.js";
import { ORDER_KINDS, ORDER_VIEWS, PART_CATEGORIES, armoryImageOf, holderLabel, modelKey, orderCode, orderTitle, withCount, withSerial } from "../../rules/armory.js";
import { itemArgs, itemFields, itemIcon, pip, placeOf } from "./item-fields.js";
import { isBuild, modelUnits, openOrderForm, orderArgs, orderFields } from "./order-form.js";
import { createPicker, createStockSection, orEmpty, wholeNumber } from "./stock-section.js";

const STATUS = {
  OPEN: { label: "Open", tone: "warning" },
  COMPLETED: { label: "Completed", tone: "case", outcome: "Outcome" },
  CANCELLED: { label: "Cancelled", tone: "neutral", outcome: "Reason" }
};

export function createOrdersSection({ data, rpc, openItem, ...context }) {
  const listEl = part(context.rootEl, "list");
  const detailEl = part(context.rootEl, "detail");
  const orders = createPicker({ keyOf: (order) => order.id, onPick: renderOrder });

  const section = createStockSection({
    ...context,
    data,
    rpc,
    noun: "work orders",
    views: ORDER_VIEWS,
    search: "Search order, item, work, or agent…",
    searchFields: (order) => [orderCode(order), order.item_name, order.item_serial, order.purchase_id, order.details, order.outcome, order.assignee_name, order.opened_name, order.closed_name, ...order.parts.map((line) => line.name)],
    getRows: () => data.orders,
    stats: (rows) => {
      const open = rows.filter((order) => order.status === "OPEN");
      return [
        ["Open", open.length],
        ["Assigned to you", open.filter((order) => order.assigned_to === context.getUserId()).length],
        ["Completed", rows.filter((order) => order.status === "COMPLETED").length]
      ];
    },
    draw(shown, emptyText) {
      const byKind = ORDER_KINDS.map((kind) => [kind, shown.filter((order) => order.kind === kind.id)]).filter(([, rows]) => rows.length);
      const entries = orders.draw(byKind.flatMap(([, rows]) => rows), orderEntry);
      listEl.replaceChildren(...orEmpty(byKind.map(([kind, rows]) => {
        const head = element("h3", "group-head", kind.label);
        head.dataset.icon = kind.icon;
        head.append(element("span", "data-label", rows.length));
        return compose("div", "pick-list", head, ...entries.splice(0, rows.length));
      }), emptyText));
    },
    onAdd: () => openOrderForm({ section, data, rpc, onOpened: orders.select })
  });
  const openChange = (order, change) => section.openChange(order.units.length > 1 ? orderTitle(order) : withSerial(order.item_name, order.item_serial), { code: `${orderCode(order)} // ${order.kind}`, ...change });

  function orderEntry(order) {
    const entry = toned(button("", null, "pick"), STATUS[order.status].tone);
    entry.append(compose("span", "pick-name", element("strong", "", orderTitle(order)), element("span", "data-label", order.assignee_name ?? "Unassigned")), element("span", "pick-code", `[${orderCode(order)}]`));
    return entry;
  }

  function unit({ item_id: id, serial }) {
    const item = data.items.find((entry) => entry.id === id);
    const label = serial ?? "No serial";
    return compose("li", "", item && pip(item), item ? linkButton(label, `Open the record for ${withSerial(item.name, serial)}`, () => openItem(item)) : element("span", "", label), element("b", "", item ? holderLabel(item) : "Not on record"));
  }

  function component(line) {
    const socket = element("span", "socket");
    socket.dataset.icon = PART_CATEGORIES.find(({ id }) => id === data.parts.find((entry) => entry.id === line.part_id)?.category)?.icon ?? "parts";
    return compose("li", "", socket, element("span", "", line.name), element("b", "", `×${formatCount(line.quantity)}`));
  }

  function renderOrder(order) {
    detailEl.hidden = !order;
    if (!order) return;
    const open = order.status === "OPEN";
    const { label, tone, outcome } = STATUS[order.status];
    const block = (heading, ...content) => [element("h4", "block-heading", heading), ...content];
    const several = order.units.length > 1;
    const item = data.items.find((entry) => entry.id === order.item_id);
    const reopens = isBuild(order) ? order.status === "CANCELLED" : item;
    const choices = !context.canManage() ? [] : open ? [["Parts", openParts], ["Complete", openComplete], ["Edit", openEdit], ["Cancel", openCancel]] : reopens ? [["Reopen", openReopen]] : [];
    detailEl.replaceChildren(
      compose("header", "sheet-head", element("span", "data-label", [orderCode(order), order.kind, several ? `${order.units.length} UNITS` : order.item_serial && `SN ${order.item_serial}`].filter(Boolean).join(" // ")), element("h3", "", several ? orderTitle(order) : item ? linkButton(order.item_name, `Open the record for ${withSerial(item.name, item.serial)}`, () => openItem(item)) : order.item_name), tagList([{ label, tone }])),
      compose("div", "sheet-columns",
        compose("div", "",
          ...block("WORK", element("p", "note-text", order.details)),
          ...(several && item ? block("UNITS", compose("ul", "component-list", ...order.units.map(unit))) : []),
          ...block("PARTS ON THIS ORDER", order.parts.length ? compose("ul", "component-list", ...order.parts.map(component)) : element("p", "form-note", "No parts added.")),
          ...(open ? [] : block(outcome.toUpperCase(), element("p", "note-text", order.outcome)))
        ),
        compose("div", "stack",
          stage({ code: orderCode(order), visual: itemVisual({ image: armoryImageOf(order.item_name), icon: itemIcon(order.item_category) }), variant: isBuild(order) && order.status !== "COMPLETED" ? "planned" : "plan" }),
          readout([
            { term: "Assigned to", description: order.assignee_name ?? "Unassigned" },
            ...section.purchaseRows(order.purchase_id),
            { term: "Opened", description: getWorldDateLabel(order.opened_at) },
            { term: "Opened by", description: order.opened_name ?? "Unknown agent" },
            ...(open ? [] : [{ term: "Closed", description: getWorldDateLabel(order.closed_at) }, { term: "Closed by", description: order.closed_name ?? "Unknown agent" }])
          ])
        )
      ),
      ...actionBar(choices.map(([text, act]) => [text, () => act(order)]))
    );
  }

  function openParts(order, selected) {
    const onOrder = (id) => order.parts.find((line) => line.part_id === id)?.quantity ?? 0;
    const parts = data.parts.filter((entry) => entry.quantity || onOrder(entry.id));
    if (!parts.length) return section.setStatus("No parts in stock.");
    let chosen = parts.some((entry) => entry.id === selected) ? selected : parts[0].id;
    openChange(order, {
      submitLabel: "Save parts",
      blocks: [{ type: "facts", heading: "Parts on this order", items: order.parts.length ? order.parts.map((line) => ({ label: line.name, value: `×${formatCount(line.quantity)}` })) : [{ label: "None", value: "No parts added.", wide: true }] }],
      note: "Set the total on this order. Raising it takes parts from stock; lowering it puts them back.",
      reasonLabel: null,
      focus: selected && "part",
      fields: [
        { name: "part", label: "Part", type: "select", value: chosen, options: parts.map((entry) => ({ value: entry.id, label: `${entry.name} · ${formatCount(entry.quantity)} in stock` })) },
        { name: "quantity", label: "Quantity on this order", type: "number", min: 0, step: 1, value: String(onOrder(chosen)), required: true }
      ],
      onChange: (values, form) => {
        if (values.part === chosen) return;
        chosen = values.part;
        form.elements.quantity.value = onOrder(chosen);
      },
      run: async ({ part, quantity }) => rpc("armory_order_set_part", { p_order_id: order.id, p_part_id: part, p_quantity: wholeNumber(quantity, 0) }),
      done: () => `${orderCode(order)} parts updated.`,
      after: () => openParts(data.orders.find((entry) => entry.id === order.id) ?? order, chosen)
    });
  }

  function openComplete(order) {
    const build = isBuild(order);
    const count = order.units.length;
    const known = modelUnits(data, order.item_name)[0];
    const toField = (field) => field.name === "serial" && count > 1 ? { ...field, label: `Serials, one per line (up to ${count})`, type: "textarea", rows: Math.min(count, 6), maxLength: undefined } : field;
    openChange(order, {
      submitLabel: "Complete order",
      note: [build ? `Adds the finished ${count > 1 ? "items" : "item"} to Armory or Vehicles.` : "", order.parts.length ? "The parts on this order are used up." : ""].filter(Boolean).join(" "),
      fields: build ? itemFields(data, { category: order.item_category, name: order.item_name, notes: known?.notes, minimum_rank: known?.minimum_rank }).filter(({ name }) => name !== "purchase_id").map(toField) : [],
      reasonLabel: "Outcome",
      run: (values) => rpc("armory_order_complete", {
        p_order_id: order.id,
        p_reason: values.reason,
        p_serials: build ? values.serial.split("\n").map((serial) => serial.trim()).filter(Boolean) : [],
        ...(build ? itemArgs(values) : {})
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
      note: "Cancel this work order? It stays on record as cancelled.",
      fields: order.parts.length ? [{ name: "parts", label: "Parts on this order", type: "select", options: [{ value: "return", label: "Return to stock" }, { value: "used", label: "Already used up" }] }] : [],
      run: ({ reason, parts }) => rpc("armory_order_cancel", { p_order_id: order.id, p_reason: reason, p_return_parts: parts !== "used" }),
      done: () => `${orderCode(order)} cancelled.`
    });
  }

  function openReopen(order) {
    openChange(order, {
      submitLabel: "Reopen order",
      note: `Reopen this ${order.status.toLowerCase()} work order? ${order.parts.length ? "Its parts stay on the order. " : ""}The earlier ${STATUS[order.status].outcome.toLowerCase()} stays in the armory log.`,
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
      section.showAll(order.status === "OPEN" ? "open" : "all");
      orders.select(order.id);
    }
  };
}
