import { renderNavButtons } from "../../ui/navigation.js";
import { button, cell, element, emptyRow, keyList, part, toned } from "../../ui/dom.js";
import { setOptions } from "../../ui/fields.js";
import { unwrap } from "../../db.js";
import { getWorldDateLabel, getWorldDateTimePresentation } from "../../rules/dates.js";
import { ARMORY_CATEGORIES, describeArmoryMove, filterArmory, latestArmoryChange } from "../../rules/armory.js";

const ALL = { id: "", icon: "armory", label: "ALL ITEMS" };
const REASON_FIELD = { name: "reason", label: "Reason", type: "textarea", maxLength: 500, required: true };
const ACTION_TONES = { ADDED: "case", ISSUED: "case", RETURNED: "neutral", REASSIGNED: "warning", REMOVED: "danger" };
const dateLabel = (value) => getWorldDateLabel(value, "—");
const categoryOf = (id) => ARMORY_CATEGORIES.find((entry) => entry.id === id) ?? ALL;
const withSerial = (text, serial) => serial ? `${text} · SN ${serial}` : text;

function stat(label, value) {
  const item = element("div");
  item.append(element("dt", "", label), element("dd", "", value));
  return item;
}

export function createArmorySection({ rootEl, dialog, getSupabaseClient, getAccess, canManage }) {
  const introEl = part(rootEl, "armory-intro");
  const readoutEl = part(rootEl, "armory-readout");
  const categoriesEl = part(rootEl, "armory-categories");
  const searchEl = part(rootEl, "armory-search");
  const holderViewEl = part(rootEl, "armory-view");
  const statusEl = part(rootEl, "armory-status");
  const gridEl = part(rootEl, "armory-items");
  const formEl = part(rootEl, "armory-add-form");
  const logEl = part(rootEl, "armory-log");
  const logBodyEl = part(rootEl, "armory-log-body");
  let items = [];
  let assignees = [];
  let log = [];
  let category = ALL.id;

  const setStatus = (message) => { statusEl.textContent = message; };
  const rpc = (name, args) => unwrap(getSupabaseClient().rpc(name, args));

  async function fetchData() {
    const manage = canManage();
    const [rows, people, entries] = await Promise.all([rpc("armory_items"), manage ? rpc("armory_assignees") : [], manage ? rpc("armory_log") : []]);
    return { items: rows ?? [], assignees: people ?? [], log: entries ?? [] };
  }

  function setData(data) {
    items = data?.items ?? [];
    assignees = data?.assignees ?? [];
    log = data?.log ?? [];
  }

  async function refresh(done) {
    try {
      setData(await fetchData());
      render();
      setStatus(done);
    } catch (error) {
      console.error(error);
      setStatus(`Saved, but the armory could not refresh. ${error.message ?? ""}`);
    }
  }

  function openChange(item, { submitLabel, note, fields = [], run, done }) {
    dialog.open({
      kicker: "LIBRARY // ARMORY",
      title: withSerial(item.name, item.serial),
      blocks: [{
        type: "form",
        note,
        fields: [...fields, REASON_FIELD],
        submitLabel,
        onSubmit: async (values) => {
          await run(values);
          dialog.close();
          await refresh(done(values));
        }
      }]
    });
  }

  function openAssign(item) {
    const options = [{ value: "", label: "In armory" }, ...assignees.map((person) => ({ value: person.user_id, label: person.agent_name }))];
    if (item.assigned_to && !options.some((option) => option.value === item.assigned_to)) options.push({ value: item.assigned_to, label: item.assignee_name ?? "Unknown agent" });
    const current = item.assigned_to ?? "";
    openChange(item, {
      submitLabel: "Save holder",
      note: `Currently ${item.assigned_to ? `issued to ${item.assignee_name ?? "an unknown agent"}` : "in the armory"}. Holders must be named personnel without the ARMORY flag.`,
      fields: [{ name: "holder", label: "Holder", type: "select", options, value: current }],
      run: ({ holder, reason }) => {
        if (holder === current) throw new Error("Choose a different holder.");
        return rpc("armory_assign", { p_item_id: item.id, p_user_id: holder || null, p_reason: reason });
      },
      done: ({ holder }) => holder ? `${item.name} issued to ${options.find((option) => option.value === holder)?.label}.` : `${item.name} returned to the armory.`
    });
  }

  function openRemove(item) {
    openChange(item, {
      submitLabel: "Remove item",
      note: "Remove this item from the armory record? It stays in the armory log. This cannot be undone.",
      run: ({ reason }) => rpc("armory_remove", { p_item_id: item.id, p_reason: reason }),
      done: () => `${item.name} removed from the armory.`
    });
  }

  function itemCard(item) {
    const kind = categoryOf(item.category);
    const node = toned(element("article", "item-card"), item.assigned_to ? "case" : undefined);
    const icon = element("span", "item-card-icon");
    icon.dataset.icon = kind.icon;
    icon.setAttribute("aria-hidden", "true");
    const head = element("header", "item-card-head", icon);
    head.append(element("span", "data-label", item.serial ? `SN ${item.serial}` : "NO SERIAL"));
    const stats = element("dl", "item-card-stats");
    stats.append(stat("Status", item.assigned_to ? "Issued" : "In armory"), stat("Holder", item.assignee_name ?? "—"), stat("Since", dateLabel(item.assigned_at)));
    node.append(head, stats);
    if (item.notes) node.append(element("p", "item-card-notes", item.notes));
    if (canManage()) {
      const actions = element("div", "item-card-actions");
      actions.append(button("Assign", () => openAssign(item)), button("Remove", () => openRemove(item)));
      node.append(actions);
    }
    const name = element("footer", "item-card-name", element("strong", "", item.name));
    name.append(element("span", "", item.category));
    node.append(name);
    node.setAttribute("aria-label", `${item.name}, ${item.category.toLowerCase()}`);
    return node;
  }

  function logRow(entry) {
    const row = element("tr");
    const when = getWorldDateTimePresentation(entry.created_at);
    const time = element("time", "", when?.label ?? entry.created_at);
    time.dateTime = entry.created_at;
    const itemCell = cell(entry.item_name);
    itemCell.append(element("small", "", withSerial(entry.item_category, entry.item_serial)));
    row.append(cell(time), cell(entry.actor_name ?? "Unknown agent"), cell(toned(element("span", "status-tone", entry.action), ACTION_TONES[entry.action])), itemCell, cell(describeArmoryMove(entry)), cell(entry.reason ?? "—"));
    return row;
  }

  function renderLog() {
    logEl.hidden = !canManage();
    if (log.length) return logBodyEl.replaceChildren(...log.map(logRow));
    emptyRow(logBodyEl, "No armory changes have been recorded.");
  }

  function renderItems() {
    const shown = filterArmory(items, { category, view: holderViewEl.value, query: searchEl.value, userId: getAccess().userId });
    gridEl.replaceChildren(...(shown.length ? shown.map(itemCard) : [element("p", "intro", items.length ? "No armory items match this view." : "The armory has no items on record.")]));
  }

  function selectCategory(id) {
    category = id;
    if (id) formEl.elements.category.value = id;
    renderItems();
  }

  function render() {
    const { userId, agentName } = getAccess();
    const inArmory = items.filter((item) => !item.assigned_to).length;
    const manage = canManage();
    introEl.textContent = manage
      ? "Add items under the categories. Assign issues an item to named personnel without the ARMORY flag or returns it to the armory. Issuing, returning, and removing need a reason; every change is kept in the armory log."
      : "Armor, equipment, and weapons on record. Items are added and issued by ARMORY flag holders.";
    formEl.hidden = !manage;
    keyList(readoutEl, [
      { term: "Agent", description: agentName },
      { term: "Issued to you", description: String(items.filter((item) => item.assigned_to === userId).length) },
      { term: "In armory", description: `${inArmory} / ${items.length}` },
      { term: "Last update", description: dateLabel(latestArmoryChange(items, log)) }
    ]);
    const count = (id) => items.filter((item) => !id || item.category === id).length;
    renderNavButtons(categoriesEl, [ALL, ...ARMORY_CATEGORIES].map((entry) => ({ ...entry, label: `${entry.label} (${count(entry.id)})` })), { activeId: category, onSelect: selectCategory });
    renderItems();
    renderLog();
  }

  setOptions(formEl.elements.category, ARMORY_CATEGORIES.map((entry) => ({ value: entry.id, label: entry.label })));
  for (const control of [searchEl, holderViewEl]) control.addEventListener("input", renderItems);
  formEl.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = Object.fromEntries([...new FormData(formEl)].map(([key, value]) => [key, value.trim()]));
    if (!values.name) return setStatus("Item name is required.");
    const controls = [...formEl.elements];
    controls.forEach((control) => { control.disabled = true; });
    setStatus("Adding item…");
    try {
      await rpc("armory_add", { p_category: values.category, p_name: values.name, p_serial: values.serial, p_notes: values.notes });
      formEl.reset();
      await refresh(`${values.name} added to the armory.`);
    } catch (error) {
      console.error(error);
      setStatus(`Not saved. ${error.message ?? "Try again."}`);
    } finally {
      controls.forEach((control) => { control.disabled = false; });
      formEl.elements.category.value = category || values.category;
    }
  });

  return {
    fetchData,
    setData,
    show: render,
    reset() {
      setData();
      category = ALL.id;
      gridEl.replaceChildren();
      logBodyEl.replaceChildren();
      setStatus("");
    }
  };
}
