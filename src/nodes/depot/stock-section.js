import { focusPressed, renderNavButtons } from "../../ui/navigation.js";
import { countStrip, linkButton, part, writeTo } from "../../ui/dom.js";
import { setOptions } from "../../ui/fields.js";
import { RELOAD_FAILED, reloadIfRefused, reloaded } from "../../db.js";
import { filterStock, toHistoryNote } from "../../rules/armory.js";

const REASON_FIELD = { name: "reason", label: "Reason", type: "textarea", maxLength: 500, required: true };

export const toOptions = (entries) => entries.map(({ id, label }) => ({ value: id, label }));

export function wholeNumber(value, minimum = 1) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < minimum) throw new Error(`Enter a whole quantity of at least ${minimum}.`);
  return number;
}

export function createStockSection({ rootEl, dialog, data, rpc, canManage, getAccess, text, refresh, noun, all, groups, groupOf, views, search, searchFields, getRows, stats, draw, onAdd, intro = () => `depot.${rootEl.dataset.section}${canManage() ? ".manage" : ""}` }) {
  const navEl = part(rootEl, "groups");
  const searchEl = part(rootEl, "search");
  const viewEl = part(rootEl, "view");
  const statusEl = part(rootEl, "status");
  const addEl = part(rootEl, "add");
  const kicker = rootEl.querySelector(".kicker").textContent;
  let group = "";

  const setStatus = writeTo(statusEl);

  const focusSelected = (index) => focusPressed(rootEl, index);

  const settle = async (message) => setStatus(await reloaded(refresh) ? message : RELOAD_FAILED);

  function openChange(title, { code, submitLabel, note, blocks = [], fields = [], reasonLabel = REASON_FIELD.label, reason, focus, onChange, run, done, after }) {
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
        onSubmit: async (values) => {
          const result = await run(values).catch(reloadIfRefused(refresh));
          if (!after) dialog.close();
          await settle(done(values, result));
          focusSelected();
          after?.(values);
        }
      }]
    });
  }

  async function openHistory(title, id) {
    try {
      const entries = await rpc("armory_log", { p_item_id: id });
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

  const viewRows = () => {
    const view = views.find((entry) => entry.value === viewEl.value) ?? views[0];
    return getRows().filter((row) => view.match(row, getAccess().userId));
  };

  function renderBody() {
    draw(filterStock(viewRows(), { group, groupOf, query: searchEl.value, searchFields }), data.notice || `No ${noun} ${getRows().length ? "match this view" : "recorded"}.`);
  }

  function render() {
    const rows = viewRows();
    const count = (id) => filterStock(rows, { group: id, groupOf }).length;
    part(rootEl, "intro").textContent = text(intro());
    if (addEl) addEl.hidden = !canManage();
    countStrip(stats(getRows()), part(rootEl, "stats"));
    if (navEl) {
      renderNavButtons(navEl, [{ id: "", ...all }, ...(typeof groups === "function" ? groups() : groups)].map((entry) => ({ ...entry, label: `${entry.label} (${count(entry.id)})` })), {
        activeId: group,
        onSelect: (id) => {
          group = id;
          renderBody();
        }
      });
    }
    renderBody();
  }

  Object.assign(searchEl, { name: `${rootEl.dataset.section}_search`, placeholder: search });
  searchEl.setAttribute("aria-label", `Search ${noun}`);
  viewEl.name = `${rootEl.dataset.section}_view`;
  setOptions(viewEl, views);
  searchEl.addEventListener("input", renderBody);
  viewEl.addEventListener("input", render);
  addEl?.addEventListener("click", () => onAdd());

  return {
    focusSelected,
    openChange,
    openHistory,
    purchaseRows,
    render,
    showAll(view = "all") {
      group = "";
      searchEl.value = "";
      viewEl.value = view;
      setStatus("");
    },
    settle,
    setStatus,
    getGroup: () => group,
    reset() {
      group = "";
      searchEl.value = "";
      viewEl.value = views[0].value;
      draw([], "");
      setStatus("");
    }
  };
}
