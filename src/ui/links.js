import { formatCount } from "../rules/format.js";

export function openLinks(dialog, { kicker, title, id, heading, sources, linked, unlink, emptyText }) {
  const tabs = sources.filter(({ options }) => options.length).map(({ id: source, label, submitLabel, note, options, columns = [], run }) => ({ id: source, label, block: dialog.form({
    submitLabel,
    note,
    fields: [{ name: "links", label: "To link", type: "rows", addLabel: "Add another", required: true, columns: [{ name: "ref", label, type: "select", searchable: true, required: true, options: [{ value: "", label: "Choose from the list" }, ...options] }, ...columns] }],
    run: ({ links }) => run(links)
  }) }));
  if (linked.length) tabs.push({ id: "unlink", label: `Unlink (${formatCount(linked.length)})`, block: dialog.form({
    submitLabel: "Unlink",
    fields: [{ name: "links", label: "Linked", type: "checkboxes", options: linked, required: true }],
    run: ({ links }) => unlink(links)
  }) });
  dialog.open({ kicker, title, blocks: [tabs.length ? { type: "tabs", id, heading, tabs } : { type: "facts", items: [{ label: heading, value: emptyText, wide: true }] }] });
}
