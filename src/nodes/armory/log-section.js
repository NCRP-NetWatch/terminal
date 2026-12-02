import { cell, element, emptyRow, part, statusCell } from "../../ui/dom.js";
import { getWorldDateTimePresentation } from "../../rules/dates.js";
import { setOptions } from "../../ui/fields.js";
import { ACTION_TONES, LOG_VIEWS, describeArmoryHolder, describeChanges, filterArmoryLog, withSerial } from "../../rules/armory.js";

function logRow(entry) {
  const row = element("tr");
  const time = element("time", "", getWorldDateTimePresentation(entry.created_at)?.label ?? entry.created_at);
  time.dateTime = entry.created_at;
  const itemCell = cell(entry.item_name);
  itemCell.append(...[withSerial(entry.item_category, entry.item_serial), ...describeChanges(entry)].map((text) => element("small", "", text)));
  row.append(cell(time), statusCell(entry.action, ACTION_TONES[entry.action]), itemCell, cell(describeArmoryHolder(entry)), cell(entry.actor_name ?? "Unknown agent"), cell(entry.reason ?? "—"));
  return row;
}

export function createLogSection({ rootEl, data, getNotice }) {
  const searchEl = part(rootEl, "log-search");
  const viewEl = part(rootEl, "log-view");
  const bodyEl = part(rootEl, "log-body");

  function render() {
    const shown = filterArmoryLog(data.log, searchEl.value, viewEl.value);
    if (shown.length) return bodyEl.replaceChildren(...shown.map(logRow));
    emptyRow(bodyEl, getNotice() || (data.log.length ? "No log entries match this view." : "No armory changes recorded."));
  }

  setOptions(viewEl, LOG_VIEWS);
  for (const control of [searchEl, viewEl]) control.addEventListener("input", render);

  return {
    render,
    reset() {
      searchEl.value = "";
      viewEl.value = LOG_VIEWS[0].value;
      bodyEl.replaceChildren();
    }
  };
}
