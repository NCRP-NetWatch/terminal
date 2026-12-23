import { focusPressed, renderNavButtons } from "./navigation.js";
import { button, countStrip, element, kickerOf, linkButton, part, writeTo } from "./dom.js";
import { setOptions } from "./fields.js";
import { RELOAD_FAILED, reloadIfRefused, reloaded } from "../db.js";
import { decide as settleRequest } from "./requests.js";
import { noneShown } from "../rules/format.js";
import { filterStock, toHistoryNote } from "../rules/armory.js";

const REASON_FIELD = { name: "reason", label: "Reason", type: "textarea", maxLength: 500, required: true };

export function wholeNumber(value, minimum = 1) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < minimum) throw new Error(`Enter a whole quantity of at least ${minimum}.`);
  return number;
}

export function createStockSection({ rootEl, dialog, data, rpc, canManage, canAdd = canManage, getAccess, text, refresh, noun, all, groups, groupOf, views, search, searchFields, getRows, stats, draw, onAdd, intro = () => `depot.${rootEl.dataset.section}${canManage() ? ".manage" : ""}` }) {
  const navEl = part(rootEl, "groups");
  const searchEl = part(rootEl, "search");
  const viewEl = part(rootEl, "view");
  const statusEl = part(rootEl, "status");
  const addEl = part(rootEl, "add");
  const kicker = kickerOf(rootEl);
  let group = "";
  const result = element("span", "stock-results");
  const clear = button("Clear filters", () => {
    showAll(views[0].value);
    render();
    searchEl.focus();
  });
  result.setAttribute("role", "status");
  const barEl = searchEl.closest(".filter-bar");
  barEl.insertBefore(result, barEl.querySelector(".button-primary")).after(clear);

  const setStatus = writeTo(statusEl);

  const focusSelected = (index) => focusPressed(rootEl, index);

  async function settle(message) {
    const fresh = await reloaded(refresh);
    setStatus(fresh ? message : RELOAD_FAILED);
    return fresh;
  }

  function openChange(title, { code, blocks = [], submitLabel, note, fields = [], reasonLabel = REASON_FIELD.label, reason, focus, onChange, run, done, after }) {
    dialog.open({
      kicker: [kicker, code].filter(Boolean).join(" // "),
      title,
      focus,
      blocks: [...blocks, {
        type: "form",
        note,
        fields: reasonLabel ? [...fields, { ...REASON_FIELD, label: reasonLabel, value: reason }] : fields,
        submitLabel,
        onChange,
        onSubmit: async (values, form) => {
          const result = await run(values, form).catch(reloadIfRefused(refresh));
          const fresh = await settle(done(values, result));
          if (fresh && after) return after(values, result);
          dialog.close();
          focusSelected();
        }
      }]
    });
  }

  const decide = (control, verb, call, done) => settleRequest(control, { say: setStatus, reload: refresh, verb, call, done });

  async function openHistory(title, id) {
    try {
      const access = getAccess();
      const entries = await rpc("armory_log", { p_item_id: id });
      if (getAccess() !== access || !rootEl.checkVisibility()) return;
      dialog.open({ kicker: `${kicker} // HISTORY`, title, blocks: [{ type: "notes", emptyText: "No changes recorded.", notes: entries.map(toHistoryNote) }] });
    } catch (error) {
      console.error(error);
      setStatus(`Could not load the history. ${error.message ?? "Try again."}`);
    }
  }

  function openPurchase({ purchase_id: id, object_code: code, memo, records }) {
    dialog.open({
      kicker: `${kicker} // PURCHASE`,
      title: id,
      blocks: [{ type: "facts", items: [{ label: "OBJCODE", value: code }, { label: "Reason", value: memo, wide: true }, { label: "Paid for", value: records.join("\n"), wide: true }] }]
    });
  }

  function purchaseRows(id) {
    const purchase = data.purchases.find((entry) => entry.purchase_id === id);
    return purchase ? [{ term: "Purchase ID", description: linkButton(id, `What purchase ${id} paid for`, () => openPurchase(purchase)) }] : [];
  }

  const viewRows = (source) => {
    const view = views.find((entry) => entry.value === viewEl.value) ?? views[0];
    return source.filter((row) => view.match(row, getAccess().userId));
  };

  function renderBody(source, rows) {
    const shown = filterStock(rows, { group, groupOf });
    const filtered = group || searchEl.value || viewEl.value !== views[0].value;
    clear.hidden = !filtered;
    result.textContent = data.notice || !filtered ? "" : `Showing ${shown.length} of ${source.length} ${noun}`;
    draw(shown, noneShown(noun, source.length, data.notice));
  }

  function renderResults(source) {
    const rows = filterStock(viewRows(source), { query: searchEl.value, searchFields });
    const count = (id) => filterStock(rows, { group: id, groupOf }).length;
    if (navEl) {
      renderNavButtons(navEl, [{ id: "", ...all }, ...(typeof groups === "function" ? groups() : groups)].map((entry) => ({ ...entry, label: `${entry.label} (${count(entry.id)})` })), {
        activeId: group,
        onSelect: (id) => {
          group = id;
          renderBody(source, rows);
        }
      });
    }
    renderBody(source, rows);
  }

  function render() {
    const source = getRows();
    part(rootEl, "intro").textContent = text(intro());
    if (addEl) addEl.hidden = !canAdd();
    countStrip(stats(source), part(rootEl, "stats"));
    renderResults(source);
  }

  function showAll(view = "all", category = "") {
    group = category;
    searchEl.value = "";
    viewEl.value = view;
    setStatus("");
  }

  Object.assign(searchEl, { name: `${rootEl.dataset.section}_search`, placeholder: search });
  searchEl.setAttribute("aria-label", `Search ${noun}`);
  viewEl.name = `${rootEl.dataset.section}_view`;
  setOptions(viewEl, views);
  searchEl.addEventListener("input", () => renderResults(getRows()));
  viewEl.addEventListener("input", render);
  addEl?.addEventListener("click", () => onAdd());

  return {
    focusSelected,
    openChange,
    decide,
    openHistory,
    purchaseRows,
    render,
    showAll,
    settle,
    setStatus,
    getGroup: () => group,
    reset() {
      showAll(views[0].value);
      draw([], "");
    }
  };
}
