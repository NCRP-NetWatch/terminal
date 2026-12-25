import { element, itemVisual, tag } from "../../ui/dom.js";
import { isProtected, protectedField } from "../../ui/classification.js";
import { REASON_NOTE, recordRemoval, revisionForm } from "../../ui/forms.js";
import { editTabs } from "../../ui/dialog.js";
import { ENTRY_LIMIT, documentField } from "../../rules/markdown.js";
import { formatList, toOptions } from "../../rules/format.js";
import { NETWATCH } from "../../rules/groups.js";
import { PROTECTED_NOTE } from "../../rules/classification.js";
import { MEMBER_ROLE, TARGET_FIELDS, entryField, isKnownAffiliation, isNetWatch, noteField, provenanceFields, readProvenance } from "../../rules/watchtower.js";

const NOT_ASSESSED = { label: "Not assessed", tone: "neutral" };
export const threatsOf = (group, codes) => [["Street", group.threat], ["Net", group.net_threat]].map(([scope, code]) => ({ scope, assessed: Boolean(code), order: codes.get("threat", code)?.order ?? 0, ...(codes.get("threat", code) ?? NOT_ASSESSED) }));

export const groupEmblem = (group) => {
  const visual = itemVisual({ image: group.emblem, icon: "groups" });
  if (group.emblem) visual.addEventListener("error", () => visual.replaceWith(itemVisual({ icon: "groups" })), { once: true });
  return visual;
};
export const groupTag = (group, label, onClick) => tag({ label, tone: group.emblemKey, visual: groupEmblem(group), onClick, ariaLabel: onClick && `Open the intelligence file for ${group.name}` });
export function affiliationTag(affiliation, group, onOpen) {
  if (group) return groupTag(group, affiliation, () => onOpen(group));
  if (isNetWatch(affiliation)) return groupTag(NETWATCH, affiliation);
  return isKnownAffiliation(affiliation) ? affiliation : element("span", "data-label", affiliation || "—");
}

export function createGroupForms({ kicker, dialog, text, getCodes, write, say, findTarget, updateTargets, addTargetNote, getGroups, onSaved }) {
  const listOf = (category, keep) => getCodes().list(category, keep);
  const threatOptions = (keep) => [{ value: "", label: NOT_ASSESSED.label }, ...listOf("threat", keep)];

  const confirmed = ({ done, run, ...block }) => ({ ...block, run: async (values, form) => {
    say("");
    const notice = await run(values, form);
    if (!notice) say(typeof done === "function" ? done(values) : done);
    return notice;
  } });
  const openForm = (title, block) => dialog.formIn(kicker)(title, confirmed(block));
  const entryArgs = (group, kind, text, details, restricted = false) => ({ p_group_id: group.id, p_kind: kind, p_text: text, p_details: details, p_restricted: restricted });
  const addEntry = (...entry) => write("watchtower_group_add_note", entryArgs(...entry));

  function edit(group, preset = {}) {
    const values = { ...preset, ...group, aliases: group?.aliases.join(", ") };
    let id;
    openForm(group?.name ?? "Add organization", {
      submitLabel: group ? "Save organization" : "Add organization",
      note: group ? "Every change is logged to this file. A renamed organization keeps its former name as another name, and its members stay linked." : "An individual whose affiliation matches this name, or another name on file, is listed as a member.",
      fields: [
        { name: "name", label: "Name", maxLength: 60, list: "watchtowerAffiliationSuggestions", required: true },
        { name: "aliases", label: "Other names, comma-separated", maxLength: 400, wide: true },
        { name: "kind", label: "Type", type: "select", options: listOf("kind", group?.kind) },
        { name: "threat", label: "Street threat", type: "select", options: threatOptions(group?.threat) },
        { name: "net_threat", label: "Net threat", type: "select", options: threatOptions(group?.net_threat) },
        { name: "turf", label: "Turf", maxLength: 160, wide: true, placeholder: "District: sub-districts" }
      ].map((field) => ({ ...field, value: values[field.name] ?? "" })),
      done: ({ name }) => { onSaved(id); return `${name} saved.`; },
      run: (entered) => write("watchtower_group_save", {
        p_id: group?.id ?? null,
        p_name: entered.name,
        p_aliases: entered.aliases.split(",").map((alias) => alias.trim()).filter(Boolean),
        p_kind: entered.kind,
        p_turf: entered.turf,
        p_threat: entered.threat,
        p_net_threat: entered.net_threat
      }, (saved) => { id = saved; })
    });
  }

  const assess = (group) => openForm(group.name, { done: "Assessment saved.", ...revisionForm({
    submitLabel: "Save assessment",
    note: "The organization’s identity, methods, leadership, territory, and history, under headings. Later developments are entered as intel.",
    field: documentField("text", "Assessment"),
    base: group.overview ?? "",
    save: (text, base) => write("watchtower_group_document", { p_id: group.id, p_text: text, p_base: base })
  }) });

  const intel = (group) => openForm(group.name, {
    submitLabel: "Log intel",
    again: ["about", "text"],
    note: `Intel on ${group.name} as a whole names no individual. An entry that names one is filed on their record, and is shown here while they are affiliated with ${group.name}.`,
    fields: [
      { ...TARGET_FIELDS.name, name: "about", label: "Individual (optional)", wide: true },
      { name: "kind", label: "Entry type", type: "select", options: listOf("intel") },
      ...provenanceFields(getCodes(), text),
      protectedField(PROTECTED_NOTE, "file"),
      entryField("Entry", { required: true })
    ],
    done: ({ about }) => about ? `Intel filed on ${findTarget(about)?.name ?? about}.` : `Intel logged to ${group.name}.`,
    run: ({ kind, about, text, ...values }) => {
      if (!about) return addEntry(group, kind, text, readProvenance(values), isProtected(values));
      const record = findTarget(about);
      if (!record) throw new Error("No target file has that name. Choose one on file, or leave Individual empty.");
      return addTargetNote(record, text, readProvenance(values), isProtected(values));
    }
  });

  const members = (group, role = MEMBER_ROLE) => openForm(group.name, {
    submitLabel: "Record members",
    note: `Select individuals on file. A file is opened when a trace is recorded. Their affiliation is set to ${group.name}, and the change is logged to their file.`,
    fields: [{ name: "members", label: "Members", type: "rows", addLabel: "Add another", required: true, columns: [{ ...TARGET_FIELDS.name, required: true }, { ...TARGET_FIELDS.role, value: role, options: listOf("role") }] }],
    done: ({ members: rows }) => `${formatList(rows.map(({ name }) => findTarget(name)?.name ?? name))} recorded with ${group.name}.`,
    run({ members: rows }) {
      const missing = rows.filter(({ name }) => !findTarget(name));
      if (missing.length) throw new Error(`No target file for ${formatList(missing.map(({ name }) => name))}.`);
      return updateTargets(rows.map(({ name, role: chosen }) => {
        const record = findTarget(name);
        const filed = group.members.some((entry) => entry.record === record && !entry.unverified);
        return [record, { name: record.name, affiliation: filed ? record.affiliation : group.name, status: record.status, role: chosen }];
      }));
    }
  });

  const locationColumns = (current) => [
    { name: "place", label: "Location", maxLength: 80, required: true, wide: true, value: current?.place },
    { name: "district", label: "District", maxLength: 60, list: "watchtowerDistrictSuggestions", value: current?.district },
    { name: "type", label: "Type", type: "select", value: current?.type, options: listOf("location", current?.type) }
  ];
  const locationArgs = (group, { place, district, type, text }) => entryArgs(group, "LOCATION", text, { place, district, type });

  const locations = (group) => openForm(group.name, {
    submitLabel: "Add locations",
    fields: [{ name: "places", label: "Locations", type: "rows", addLabel: "Add another", required: true, columns: [...locationColumns(), { name: "text", label: "Notes", maxLength: ENTRY_LIMIT }] }],
    done: ({ places }) => `${formatList(places.map(({ place }) => place))} saved.`,
    run: ({ places }) => write("watchtower_group_add_note", places.map((row) => locationArgs(group, row)))
  });

  function location(group, current) {
    dialog.open({
      kicker,
      title: current.place,
      blocks: [
        { type: "notes", notes: [current.note] },
        editTabs("group-location", "Location",
          dialog.form(confirmed({ submitLabel: "Save location", fields: [...locationColumns(current), noteField("Notes")], done: ({ place }) => `${place} saved.`, run: (values) => write("watchtower_group_add_note", locationArgs(group, values)) })),
          dialog.form(confirmed({ submitLabel: "Clear location", note: `Take ${current.place} off ${group.name}’s file? It stays in the file history.`, fields: [noteField("Reason", { required: true })], done: `${current.place} cleared.`, run: ({ text }) => addEntry(group, "LOCATION_CLEARED", text, { place: current.place }) })), "Clear")
      ]
    });
  }

  function relations(group) {
    const others = getGroups().filter((other) => other.id !== group.id);
    if (!others.length) return say("Add another organization before recording a relation.");
    openForm(group.name, {
      submitLabel: "Record relations",
      note: "Recorded on both files.",
      fields: [{ name: "relations", label: "Relations", type: "rows", addLabel: "Add another", required: true, columns: [
        { name: "group", label: "Organization", type: "select", required: true, options: [{ value: "", label: "Choose organization" }, ...toOptions(others, (other) => other.name)] },
        { name: "stance", label: "Relation", type: "select", options: listOf("stance") },
        { name: "text", label: "Context", maxLength: ENTRY_LIMIT }
      ] }],
      done: "Relations recorded on both files.",
      run: ({ relations: rows }) => write("watchtower_group_add_note", rows.map(({ group: other, stance, text }) => entryArgs(group, "RELATION", text, { group: Number(other), stance })))
    });
  }

  const remove = (group) => openForm(group.name, { done: `${group.name} removed.`, ...recordRemoval("group", group, "organization", { text, write }) });
  const merge = (group) => openForm(group.name, {
    submitLabel: "Merge files",
    note: text("watchtower.groups.merge"),
    fields: [
      { name: "duplicate", label: "Duplicate organization", type: "select", searchable: true, required: true, options: [{ value: "", label: "Choose organization" }, ...toOptions(getGroups().filter((other) => other.id !== group.id), (other) => other.name)] },
      REASON_NOTE
    ],
    done: `The duplicate is merged into ${group.name}.`,
    run: ({ duplicate, reason }) => write("watchtower_group_merge", { p_keep: group.id, p_merge: Number(duplicate), p_reason: reason })
  });
  const run = (record, { label, block: { onSubmit, ...block } }) => openForm(record.name, { ...block, heading: label, done: "Changes saved.", run: onSubmit });

  return { edit, assess, intel, members, locations, location, relations, merge, remove, run };
}
