import { renderNavButtons } from "../../ui/navigation.js";
import { button, cell, element, emptyRow, keyList, part, toned } from "../../ui/dom.js";
import { setOptions } from "../../ui/fields.js";
import { unwrap } from "../../db.js";
import { getWorldDateLabel, getWorldDateTimePresentation } from "../../rules/dates.js";
import { ARMORY_CATEGORIES, armoryImageOf, describeArmoryHolder, filterArmory, filterArmoryLog } from "../../rules/armory.js";

const ALL = { id: "", icon: "armory", label: "ALL ITEMS" };
const LOG = { id: "LOG", icon: "armory-log", label: "ARMORY LOG" };
const INTROS = {
  manage: "One entry per physical item. Issuing, returning, reassigning, and removing need a reason; every change is recorded in the armory log.",
  view: "Armor, equipment, and weapons on record and who holds them. ARMORY flag holders add, issue, and return items.",
  log: "Every armory change, newest first (latest 500). Search by item, serial, agent, action, or reason to trace an item's history."
};
const REASON_FIELD = { name: "reason", label: "Reason", type: "textarea", maxLength: 500, required: true };
const ACTION_TONES = { ADDED: "case", EDITED: "neutral", ISSUED: "case", RETURNED: "neutral", REASSIGNED: "warning", REMOVED: "danger" };
const CATEGORY_OPTIONS = ARMORY_CATEGORIES.map((entry) => ({ value: entry.id, label: entry.label }));
const categoryOf = (id) => ARMORY_CATEGORIES.find((entry) => entry.id === id) ?? ALL;
const withSerial = (text, serial) => serial ? `${text} · SN ${serial}` : text;
const holderOf = (item) => item.assignee_name ?? "an unknown agent";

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
  const logSearchEl = part(rootEl, "armory-log-search");
  const logBodyEl = part(rootEl, "armory-log-body");
  const itemViewEls = [part(rootEl, "armory-items-filter"), gridEl];
  const logViewEls = [part(rootEl, "armory-log-filter"), part(rootEl, "armory-log")];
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

  function openChange(item, { submitLabel, note, fields = [], reason = true, run, done }) {
    dialog.open({
      kicker: "LIBRARY // ARMORY",
      title: withSerial(item.name, item.serial),
      blocks: [{
        type: "form",
        note,
        fields: reason ? [...fields, REASON_FIELD] : fields,
        submitLabel,
        onSubmit: async (values) => {
          await run(values);
          dialog.close();
          await refresh(done(values));
        }
      }]
    });
  }

  function openIssue(item) {
    const options = assignees.filter((person) => person.user_id !== item.assigned_to).map((person) => ({ value: person.user_id, label: person.agent_name }));
    if (!options.length) return setStatus("No other named NCFO personnel are available to hold this item.");
    openChange(item, {
      submitLabel: item.assigned_to ? "Reassign item" : "Issue item",
      note: item.assigned_to ? `Currently issued to ${holderOf(item)}.` : "Currently in the armory.",
      fields: [{ name: "holder", label: item.assigned_to ? "New holder" : "Issue to", type: "select", options, value: options[0].value, required: true }],
      run: ({ holder, reason }) => rpc("armory_assign", { p_item_id: item.id, p_user_id: holder, p_reason: reason }),
      done: ({ holder }) => `${item.name} ${item.assigned_to ? "reassigned" : "issued"} to ${options.find((option) => option.value === holder)?.label}.`
    });
  }

  function openReturn(item) {
    openChange(item, {
      submitLabel: "Return item",
      note: `Return this item from ${holderOf(item)} to the armory.`,
      run: ({ reason }) => rpc("armory_assign", { p_item_id: item.id, p_user_id: null, p_reason: reason }),
      done: () => `${item.name} returned to the armory.`
    });
  }

  function openEdit(item) {
    openChange(item, {
      submitLabel: "Save item",
      note: "Correct the item's details. Changes are recorded in the armory log.",
      reason: false,
      fields: [
        { name: "category", label: "Category", type: "select", options: CATEGORY_OPTIONS, value: item.category },
        { name: "name", label: "Item", maxLength: 80, value: item.name, required: true },
        { name: "serial", label: "Serial", maxLength: 40, value: item.serial ?? "" },
        { name: "notes", label: "Notes", type: "textarea", maxLength: 500, value: item.notes ?? "" }
      ],
      run: (values) => rpc("armory_update", { p_item_id: item.id, p_category: values.category, p_name: values.name, p_serial: values.serial, p_notes: values.notes }),
      done: (values) => `${values.name} updated.`
    });
  }

  function openRemove(item) {
    openChange(item, {
      submitLabel: "Remove item",
      note: `${item.assigned_to ? `Currently issued to ${holderOf(item)}. ` : ""}Remove this item from the armory record? Its history stays in the armory log.`,
      run: ({ reason }) => rpc("armory_remove", { p_item_id: item.id, p_reason: reason }),
      done: () => `${item.name} removed from the armory.`
    });
  }

  function itemCard(item) {
    const node = toned(element("article", "item-card"), item.assigned_to ? "case" : undefined);
    const name = element("header", "item-card-name", element("strong", "", item.name));
    name.append(element("span", "", item.category));
    const image = armoryImageOf(item.name);
    const icon = element(image ? "img" : "span", image ? "item-card-image" : "item-card-icon");
    if (image) Object.assign(icon, { src: image, alt: "" });
    else icon.dataset.icon = categoryOf(item.category).icon;
    icon.setAttribute("aria-hidden", "true");
    const head = element("div", "item-card-head", icon);
    head.append(element("span", "data-label", item.serial ? `SN ${item.serial}` : "NO SERIAL"));
    const stats = element("dl", "item-card-stats");
    stats.append(stat("Status", item.assigned_to ? "Issued" : "In armory"), stat("Holder", item.assignee_name ?? "—"), stat("Since", getWorldDateLabel(item.holder_since, "—")));
    node.append(name, head, stats);
    if (item.notes) node.append(element("p", "item-card-notes", item.notes));
    if (canManage()) {
      const actions = item.assigned_to ? [["Return", openReturn], ["Reassign", openIssue], ["Edit", openEdit], ["Remove", openRemove]] : [["Issue", openIssue], ["Edit", openEdit], ["Remove", openRemove]];
      const row = element("div", "item-card-actions");
      row.append(...actions.map(([label, open]) => button(label, () => open(item))));
      node.append(row);
    }
    node.setAttribute("aria-label", `${item.name}, ${item.category.toLowerCase()}`);
    return node;
  }

  function logRow(entry) {
    const row = element("tr");
    const time = element("time", "", getWorldDateTimePresentation(entry.created_at)?.label ?? entry.created_at);
    time.dateTime = entry.created_at;
    const itemCell = cell(entry.item_name);
    itemCell.append(element("small", "", withSerial(entry.item_category, entry.item_serial)));
    if (entry.changes) itemCell.append(element("small", "", entry.changes));
    row.append(cell(time), cell(toned(element("span", "status-tone", entry.action), ACTION_TONES[entry.action])), itemCell, cell(describeArmoryHolder(entry)), cell(entry.actor_name ?? "Unknown agent"), cell(entry.reason ?? "—"));
    return row;
  }

  function renderLog() {
    const shown = filterArmoryLog(log, logSearchEl.value);
    if (shown.length) return logBodyEl.replaceChildren(...shown.map(logRow));
    emptyRow(logBodyEl, log.length ? "No log entries match this search." : "No armory changes have been recorded.");
  }

  function renderItems() {
    const shown = filterArmory(items, { category, view: holderViewEl.value, query: searchEl.value, userId: getAccess().userId });
    gridEl.replaceChildren(...(shown.length ? shown.map(itemCard) : [element("p", "intro", items.length ? "No armory items match this view." : "The armory has no items on record.")]));
  }

  function selectCategory(id) {
    category = id;
    const showLog = id === LOG.id;
    itemViewEls.forEach((el) => { el.hidden = showLog; });
    logViewEls.forEach((el) => { el.hidden = !showLog; });
    introEl.textContent = showLog ? INTROS.log : canManage() ? INTROS.manage : INTROS.view;
    if (showLog) return renderLog();
    if (id) formEl.elements.category.value = id;
    renderItems();
  }

  function render() {
    const manage = canManage();
    const issued = items.filter((item) => item.assigned_to);
    if (category === LOG.id && !manage) category = ALL.id;
    formEl.hidden = !manage;
    keyList(readoutEl, [
      { term: "Items", description: String(items.length) },
      { term: "In armory", description: String(items.length - issued.length) },
      { term: "Issued", description: String(issued.length) },
      { term: "Issued to you", description: String(issued.filter((item) => item.assigned_to === getAccess().userId).length) }
    ]);
    const count = (id) => items.filter((item) => !id || item.category === id).length;
    const entries = [ALL, ...ARMORY_CATEGORIES].map((entry) => ({ ...entry, label: `${entry.label} (${count(entry.id)})` }));
    renderNavButtons(categoriesEl, manage ? [LOG, ...entries] : entries, { activeId: category, onSelect: selectCategory });
    renderLog();
    selectCategory(category);
  }

  setOptions(formEl.elements.category, CATEGORY_OPTIONS);
  for (const control of [searchEl, holderViewEl]) control.addEventListener("input", renderItems);
  logSearchEl.addEventListener("input", renderLog);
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
      formEl.elements.category.value = category && category !== LOG.id ? category : values.category;
    }
  });

  return {
    fetchData,
    setData,
    show: render,
    reset() {
      setData();
      category = ALL.id;
      for (const control of [searchEl, logSearchEl]) control.value = "";
      holderViewEl.value = "all";
      gridEl.replaceChildren();
      logBodyEl.replaceChildren();
      setStatus("");
    }
  };
}
