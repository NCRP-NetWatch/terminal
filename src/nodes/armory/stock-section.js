import { renderNavButtons } from "../../ui/navigation.js";
import { element, linkButton, part, stage, statList } from "../../ui/dom.js";
import { setOptions } from "../../ui/fields.js";
import { filterStock, toHistoryNote } from "../../rules/armory.js";

const REASON_FIELD = { name: "reason", label: "Reason", type: "textarea", maxLength: 500, required: true };

export const toOptions = (entries) => entries.map(({ id, label }) => ({ value: id, label }));
export const orEmpty = (nodes, text) => nodes.length ? nodes : [stage({ visual: element("p", "intro", text), variant: "plan" })];

export function wholeNumber(value, minimum = 1) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < minimum) throw new Error(`Enter a whole quantity of at least ${minimum}.`);
  return number;
}

export function createPicker({ keyOf, onPick }) {
  let selected;
  let entries = [];
  const mark = () => entries.forEach(({ key, node }) => node.setAttribute("aria-pressed", String(key === selected)));

  return {
    select: (key) => { selected = key; },
    draw(rows, renderEntry) {
      const current = rows.find((row) => keyOf(row) === selected) ?? rows[0];
      selected = current && keyOf(current);
      entries = rows.map((row) => {
        const entry = { key: keyOf(row), node: renderEntry(row) };
        entry.node.addEventListener("click", () => {
          selected = entry.key;
          mark();
          onPick(row);
        });
        return entry;
      });
      mark();
      onPick(current);
      return entries.map(({ node }) => node);
    }
  };
}

export function createStockSection({ rootEl, dialog, data, rpc, canManage, getUserId, getNotice, refresh, noun, intros, all, groups, views, search, searchFields, getRows, stats, draw, onAdd }) {
  const navEl = part(rootEl, "groups");
  const searchEl = part(rootEl, "search");
  const viewEl = part(rootEl, "view");
  const statusEl = part(rootEl, "status");
  const addEl = part(rootEl, "add");
  const kicker = rootEl.querySelector(".kicker").textContent;
  let group = "";

  const setStatus = (message) => { statusEl.textContent = message; };

  function focusSelected() {
    const entry = [...rootEl.querySelectorAll('[aria-pressed="true"]')].at(-1);
    entry?.scrollIntoView({ block: "nearest" });
    entry?.focus({ preventScroll: true });
  }

  async function settle(message) {
    try {
      await refresh();
      setStatus(message);
    } catch (error) {
      console.error(error);
      setStatus("Saved, but the armory could not reload. Refresh the page to see the change.");
    }
  }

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
          const result = await run(values).catch((error) => {
            if (error.code) void refresh().catch(console.error);
            throw error;
          });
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
      dialog.open({ kicker: `${kicker} // HISTORY`, title, blocks: [{ type: "notes", emptyText: "No armory changes recorded.", notes: entries.map(toHistoryNote) }] });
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
    return getRows().filter((row) => view.match(row, getUserId()));
  };

  function renderBody() {
    draw(filterStock(viewRows(), { group, query: searchEl.value, searchFields }), getNotice() || `No ${noun} ${getRows().length ? "match this view" : "recorded"}.`);
  }

  function render() {
    const rows = viewRows();
    const count = (id) => rows.filter((row) => !id || row.category === id).length;
    part(rootEl, "intro").textContent = canManage() ? intros.manage : intros.view;
    if (addEl) addEl.hidden = !canManage();
    statList(stats(getRows()).map(([label, value]) => ({ label, value: String(value) })), part(rootEl, "stats"));
    if (navEl) {
      renderNavButtons(navEl, [{ id: "", ...all }, ...groups].map((entry) => ({ ...entry, label: `${entry.label} (${count(entry.id)})` })), {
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
