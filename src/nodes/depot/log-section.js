import { cell, compose, countStrip, element, keyList, noteRow, part, rowGroup, toned } from "../../ui/dom.js";
import { getWorldDateLabel, getWorldTimeLabel } from "../../rules/dates.js";
import { plural } from "../../rules/format.js";
import { setOptions } from "../../ui/fields.js";
import { ACTION_TONES, LOG_VIEWS, categoryName, describeOrder, filterLog, logChanges, logReason, mergeLog, withCount, withSerial } from "../../rules/armory.js";
import { itemLink, orderLink, thumbnail } from "./item-fields.js";

const STATS = [["Added", "ADDED"], ["Issued", "ISSUED"], ["Returned", "RETURNED"], ["Removed", "REMOVED"]];

function stockShift(from, to) {
  const moved = to - from;
  return toned(element("span", "data-label", `${moved > 0 ? "+" : "−"}${Math.abs(moved)}`), moved > 0 ? "case" : "neutral");
}

export function createLogSection({ rootEl, data, getNotice, openItem, openOrder }) {
  const searchEl = part(rootEl, "log-search");
  const viewEl = part(rootEl, "log-view");
  const tableEl = part(rootEl, "list");

  function changeLine({ label, from, to }) {
    const order = label === "Order" && data.orders.find((entry) => describeOrder(entry) === to);
    return { term: label, description: compose("span", "", from !== undefined && `${from} → `, element("b", "", order ? orderLink(order, openOrder) : to), label === "Stock" && stockShift(from, to)) };
  }

  function logRow(entry) {
    const order = data.orders.find(({ id }) => id === entry.item_id);
    const item = data.items.find(({ id }) => id === (order ?? entry).item_id);
    const tone = ACTION_TONES[entry.action];
    const name = withCount(entry.item_name, entry.units);
    const time = element("time", "", getWorldTimeLabel(entry.created_at));
    time.dateTime = entry.created_at;
    const changes = element("dl", "change-list");
    keyList(changes, logChanges(entry).map(changeLine));
    return compose("tr", "",
      toned(cell(time, "log-time"), tone),
      cell(toned(element("span", "tag", entry.action), tone)),
      cell(compose("div", "ledger-item",
        thumbnail(entry.item_name, entry.item_category),
        compose("div", "ledger-name", element("strong", "", item ? itemLink(item, name, openItem) : name), element("small", "", withSerial(categoryName(entry.item_category), entry.serials.join(", "))))
      )),
      cell(changes),
      cell(logReason(entry) ?? ""),
      cell(entry.actor_name ?? "Unknown agent")
    );
  }

  function render() {
    const shown = filterLog(data.log, searchEl.value, viewEl.value);
    const days = Map.groupBy(shown, (entry) => getWorldDateLabel(entry.created_at));
    const columns = tableEl.tHead.rows[0].cells.length;
    const groups = [...days].map(([label, entries]) => rowGroup({ label, count: plural(entries.length, "change"), columns }, mergeLog(entries).map(logRow)));
    const empty = compose("tbody", "", noteRow(getNotice() || (data.log.length ? "No changes match this view." : "No changes recorded."), columns));
    countStrip([["Changes", shown.length], ...STATS.map(([label, action]) => [label, shown.filter((entry) => entry.action === action).length])], part(rootEl, "stats"));
    tableEl.replaceChildren(tableEl.tHead, ...(groups.length ? groups : [empty]));
  }

  setOptions(viewEl, LOG_VIEWS);
  for (const control of [searchEl, viewEl]) control.addEventListener("input", render);

  return {
    render,
    reset() {
      searchEl.value = "";
      viewEl.value = LOG_VIEWS[0].value;
      tableEl.replaceChildren(tableEl.tHead);
    }
  };
}
