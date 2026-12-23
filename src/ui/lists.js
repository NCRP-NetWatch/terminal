import { NODES, OPEN_NODES } from "../access.js";
import { RELOAD_FAILED, reloadIfRefused } from "../db.js";
import { TONES, formatCount, plural } from "../rules/format.js";
import { excerpt } from "../rules/markdown.js";
import { VALUE_CHOICES } from "../rules/watchtower.js";
import { editTabs } from "./dialog.js";
import { blockHeading, button, compose, element, keyList, kickerOf, tag } from "./dom.js";
import { showField } from "./forms.js";

const RETIRE_NOTE = "A retired entry stays on every record that already uses it and is no longer offered.";
const RESTORE_NOTE = "A restored entry is offered again wherever this list is used.";
const NODE_OPTIONS = OPEN_NODES.filter((n) => n.id !== "collator").map(({ id, title }) => ({ value: id, label: title }));
const nodeTitle = (id) => NODES.find((node) => node.id === id)?.title ?? id;
const toneField = (value, blank) => ({ name: "tone", label: "Color", type: "select", value: value ?? "", options: blank ? [{ value: "", label: "None" }, ...TONES] : TONES });
const yesNo = (name, label, value, [yes, no]) => ({ name, label, type: "select", value: String(Boolean(value)), options: [{ value: "true", label: yes }, { value: "false", label: no }] });
const range = (row) => row.value_key && `${formatCount(row.value_min)}–${formatCount(row.value_max)} ${row.value_key === "amount" ? "eddies" : "minutes"}`;

const KINDS = {
  code: {
    fields: (row) => [{ name: "label", label: "Label", maxLength: 80, value: row?.label ?? "", required: true }, toneField(row?.tone, true)],
    describe: (row) => element("span", "data-label", row.key)
  },
  charge: {
    fields: (row, extra) => [
      { name: "label", label: "Name", maxLength: 40, value: row?.label ?? "", required: true },
      toneField(row?.tone ?? "neutral"),
      { name: "method", label: "Applies to", type: "select", value: row?.method ?? "", options: [{ value: "", label: "Every trace" }, ...extra.methods] },
      yesNo("reason_required", "Reason", row?.reason_required ?? true, ["Required", "Optional"]),
      ...(row ? [] : [{ name: "value_key", label: "Records", type: "select", options: VALUE_CHOICES }]),
      { name: "min", label: "Least", type: "number", min: 1, step: 1, value: row?.value_min ?? "" },
      { name: "max", label: "Most", type: "number", min: 1, step: 1, value: row?.value_max ?? "" },
      { name: "description", label: "When it applies", type: "textarea", rows: 4, maxLength: 600, value: row?.description ?? "", required: true }
    ],
    onChange: (row) => (values, form) => ["min", "max"].forEach((name) => showField(form, name, Boolean(row ? row.value_key : values.value_key))),
    read: (values) => ({ ...values, reason_required: values.reason_required === "true" }),
    describe: (row, extra) => compose("span", "", row.description, element("small", "", [extra.methods.find(({ value }) => value === row.method)?.label ?? "Every trace", range(row), row.reason_required ? "Reason required" : "Reason optional"].filter(Boolean).join(" · ")))
  },
  status: {
    fields: (row) => [
      ...(row ? [] : [{ name: "code", label: "Code", maxLength: 40, required: true }]),
      toneField(row?.tone ?? "neutral"),
      yesNo("is_default", "New targets", row?.is_default, ["Start with this status", "Not the default"]),
      { name: "notice", label: "Trace notice", maxLength: 120, value: row?.notice ?? "" },
      { name: "description", label: "Description", type: "textarea", rows: 4, maxLength: 600, value: row?.description ?? "", required: true }
    ],
    read: (values) => ({ ...values, is_default: values.is_default === "true" }),
    describe: (row) => compose("span", "", row.description, row.is_default && element("small", "", "Default for new targets"))
  },
  post: {
    fields: (row) => [
      { name: "label", label: "Post", maxLength: 60, value: row?.label ?? "", required: true },
      { name: "node", label: "NODE", type: "select", value: row?.node, options: NODE_OPTIONS },
      { name: "seats", label: "Seats (blank for any number)", type: "number", min: 1, max: 20, step: 1, value: row?.seats ?? "" }
    ],
    retireNote: "Retiring a post relieves everyone who holds it. The change is entered in their access history.",
    describe: (row) => element("span", "data-label", [nodeTitle(row.node), row.seats ? plural(row.seats, "seat") : "Any number", plural(row.holders, "holder")].join(" · "))
  },
  classification: {
    fields: (row, extra) => [
      { name: "marking", label: "Marking", maxLength: 60, value: row?.marking ?? "", required: true, wide: true },
      { name: "code", label: "Short code", maxLength: 12, value: row?.code ?? "", required: true },
      toneField(row?.tone ?? "warning"),
      { name: "level", label: "Sensitivity (1–9)", type: "number", min: 1, max: 9, step: 1, value: row?.level ?? 2, required: true },
      { name: "audience", label: "Who may read it", type: "textarea", rows: 2, maxLength: 300, value: row?.audience ?? "", required: true },
      { name: "capabilities", label: "Readers hold any of", type: "checkboxes", value: row?.capabilities ?? [], options: extra.capability_options.map((name) => ({ value: name, label: name })) },
      { name: "applies_to", label: "Offered for", type: "checkboxes", value: row?.applies_to ?? [], options: extra.record_types }
    ],
    retireNote: "A retired classification stays on every record that carries it, continues to protect it and is no longer offered.",
    describe: (row, extra) => compose("span", "", row.audience, element("small", "", [`Level ${row.level}`, row.applies_to.length ? `Offered for ${row.applies_to.map((key) => extra.record_types.find(({ value }) => value === key)?.label ?? key).join(", ")}` : "Not offered for records", `${plural(Object.values(row.usage).reduce((sum, count) => sum + count, 0), "record")} classified`].join(" · ")))
  },
  text: {
    fields: (row) => [{ name: "body", label: "Text", type: "textarea", rows: 12, maxLength: 10000, value: row.body, required: true }],
    describe: (row) => element("span", "", excerpt(row.body, 160))
  },
  classified: {
    fields: (row, extra) => [{ name: "default", label: "Default classification", type: "select", value: row.default ?? "", wide: true, options: [...(row.optional ? [{ value: "", label: "Unclassified" }] : []), ...extra.classification_options.filter(({ applies_to: types, value }) => types.includes(row.key) || value === row.default)] }],
    describe: (row, extra) => element("span", "data-label", `Default: ${extra.classification_options.find(({ value }) => value === row.default)?.label ?? (row.default ? row.default : "Unclassified")}`)
  }
};

export function createLists({ dialog, rpc, getAccess, reload }) {
  const sectionEl = (key) => {
    const [node, section] = key.split("/");
    return document.getElementById(`${node}View`)?.querySelector(`[data-section="${section}"]`);
  };
  const listsIn = (sectionKey) => getAccess().lists.filter((list) => list.sections.includes(sectionKey)).sort((a, b) => (b.sections[0] === sectionKey) - (a.sections[0] === sectionKey));
  const listOf = (key) => getAccess().lists.find((list) => list.key === key);
  const kickerFor = (sectionKey) => kickerOf(sectionEl(sectionKey));

  async function finish(list, sectionKey) {
    if (!await reload(list)) return RELOAD_FAILED;
    if (sectionKey) await open(sectionKey, list.key);
    else dialog.close();
  }

  function edit(list, row, extra, sectionKey) {
    const refused = reloadIfRefused(() => reload(list));
    const kind = KINDS[list.kind];
    const shown = extra.rows.filter((entry) => !entry.retired);
    const movable = list.open && !row?.retired;
    const position = row ? shown.indexOf(row) + 1 : shown.length + 1;
    const save = {
      type: "form",
      submitLabel: row ? `Save ${list.noun}` : `Add ${list.noun}`,
      fields: [...kind.fields(row, extra), ...(movable ? [{ name: "position", label: "Position", type: "number", min: 1, max: shown.length + (row ? 0 : 1), step: 1, value: position }] : [])],
      onChange: kind.onChange?.(row),
      onSubmit: async (values) => {
        await rpc("config_save", { p_list: list.key, p_key: row?.key ?? null, p_values: kind.read?.(values) ?? values }).catch(refused);
        return finish(list, sectionKey);
      }
    };
    const retire = list.open && row && !row.locked && {
      type: "form",
      submitLabel: `${row.retired ? "Restore" : "Retire"} ${list.noun}`,
      note: row.retired ? RESTORE_NOTE : kind.retireNote ?? RETIRE_NOTE,
      fields: [],
      onSubmit: async () => {
        await rpc("config_retire", { p_list: list.key, p_key: row.key, p_retired: !row.retired }).catch(refused);
        return finish(list, sectionKey);
      }
    };
    dialog.open({ kicker: sectionKey ? kickerFor(sectionKey) : list.label.toUpperCase(), title: row?.label ?? `Add ${list.noun}`, blocks: [retire ? editTabs(`list-${list.key}`, `${row.label} actions`, save, retire, row.retired ? "Restore" : "Retire") : save] });
  }

  function listView(list, data, sectionKey) {
    const extra = { ...data, rows: data[list.key] };
    const entry = (row) => ({ term: tag({ label: row.label, tone: row.tone ?? undefined, onClick: () => edit(list, row, extra, sectionKey), ariaLabel: `Edit ${row.label}` }), description: KINDS[list.kind].describe(row, extra) });
    const retired = extra.rows.filter((row) => row.retired);
    return compose("div", "stack",
      keyList(element("dl", "key-list"), extra.rows.filter((row) => !row.retired).map(entry)),
      retired.length > 0 && blockHeading(`Retired (${retired.length})`),
      retired.length > 0 && keyList(element("dl", "key-list"), retired.map(entry)),
      list.open && compose("div", "form-actions", button(`Add ${list.noun}`, () => edit(list, null, extra, sectionKey), "button-primary")));
  }

  const rowsOf = (lists, kicker) => rpc("config_rows", { p_lists: lists.map((list) => list.key) }).catch((error) => {
    dialog.open({ kicker, title: "Lists", blocks: [{ type: "facts", items: [{ label: "Could not load the lists", value: error.message, wide: true }] }] });
  });

  async function open(sectionKey, active) {
    const shown = listsIn(sectionKey);
    const kicker = kickerFor(sectionKey);
    const data = await rowsOf(shown, kicker);
    if (!data) return;
    const blocks = shown.length === 1
      ? [{ type: "content", heading: shown[0].label, content: listView(shown[0], data, sectionKey) }]
      : [{ type: "tabs", id: `lists-${sectionKey}`, heading: "Lists", active, tabs: shown.map((list) => ({ id: list.key, label: list.label, block: { type: "content", content: listView(list, data, sectionKey) } })) }];
    dialog.open({ kicker, title: "Lists", blocks });
  }

  async function editEntry(key, code) {
    const list = listOf(key);
    const data = list && await rowsOf([list], list.label.toUpperCase());
    const row = data?.[key].find((entry) => entry.key === code);
    if (row || (data && code === null && list.open)) edit(list, row ?? null, { ...data, rows: data[key] });
  }

  function sync() {
    for (const old of document.querySelectorAll("[data-lists]")) old.remove();
    for (const key of new Set(getAccess().lists.flatMap((list) => list.sections))) {
      const heading = sectionEl(key)?.querySelector(":scope > .section-head > .section-head-title > h2");
      if (!heading || heading.closest("[data-list-editor]")) continue;
      const node = button("", () => void open(key), "lists-button");
      Object.assign(node.dataset, { lists: key, icon: "maintenance" });
      node.title = `Lists used in ${heading.textContent}`;
      node.setAttribute("aria-label", node.title);
      heading.after(node);
    }
  }

  return { sync, open, edit: editEntry, can: (key) => Boolean(listOf(key)) };
}
