import { itemVisual, tag } from "../../ui/dom.js";
import { revisionForm, removalForm } from "../../ui/forms.js";
import { documentField } from "../../rules/markdown.js";
import { toOptions } from "../../rules/format.js";
import { MEMBER_ROLE, TARGET_FIELDS, entryField, noteField, provenanceFields, readProvenance } from "../../rules/watchtower.js";

const NOT_ASSESSED = { label: "Not assessed", tone: "neutral" };
export const threatsOf = (group, codes) => [["Street", group.threat], ["Net", group.net_threat]].map(([scope, code]) => ({ scope, assessed: Boolean(code), order: codes.get("threat", code)?.order ?? 0, ...(codes.get("threat", code) ?? NOT_ASSESSED) }));

export const groupEmblem = (group) => {
  const visual = itemVisual({ image: group.emblem, icon: "groups" });
  if (group.emblem) visual.addEventListener("error", () => visual.replaceWith(itemVisual({ icon: "groups" })), { once: true });
  return visual;
};
export const groupTag = (group, label, onClick) => tag({ label, tone: group.emblemKey, visual: groupEmblem(group), onClick, ariaLabel: onClick && `Open the intelligence file for ${group.name}` });

export function createGroupForms({ kicker, dialog, getCodes, write, say, findTarget, updateTarget, addTargetNote, getGroups, onSaved }) {
  const listOf = (category, keep) => getCodes().list(category, keep);
  const threatOptions = (keep) => [{ value: "", label: NOT_ASSESSED.label }, ...listOf("threat", keep)];

  const confirmed = ({ done, run, ...block }) => ({ ...block, run: async (values, form) => {
    say("");
    const notice = await run(values, form);
    if (!notice) say(typeof done === "function" ? done(values) : done);
    return notice;
  } });
  const openForm = (title, block) => dialog.formIn(kicker)(title, confirmed(block));
  const addEntry = (group, kind, text, details) => write("watchtower_group_add_note", { p_group_id: group.id, p_kind: kind, p_text: text, p_details: details });

  function edit(group, preset = {}) {
    const values = { ...preset, ...group, aliases: group?.aliases.join(", ") };
    let id;
    openForm(group?.name ?? "Add organization", {
      submitLabel: group ? "Save organization" : "Add organization",
      note: group ? "Every change is logged to this file. A renamed organization keeps its old name as another name, so its members stay linked." : "Individuals whose affiliation matches the name or another name are listed as members.",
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
        p_net_threat: entered.net_threat,
        p_overview: null
      }, (saved) => { id = saved; })
    });
  }

  const assess = (group) => openForm(group.name, { done: "Assessment saved.", ...revisionForm({
    submitLabel: "Save assessment",
    note: "Who they are, how they operate, leadership, territory and history, organized with headings. Intel entries record later developments.",
    field: documentField("text", "Assessment"),
    base: group.overview ?? "",
    save: (text, base) => write("watchtower_group_document", { p_id: group.id, p_text: text, p_base: base })
  }) });

  const intel = (group) => openForm(group.name, {
    submitLabel: "Log intel",
    note: `Leave Individual empty for intel on ${group.name} as a whole. Name one and the entry is filed on their record; it still shows here while they are affiliated with ${group.name}.`,
    fields: [
      { ...TARGET_FIELDS.name, name: "about", label: "Individual (optional)", wide: true },
      { name: "kind", label: "Entry type", type: "select", options: listOf("intel") },
      ...provenanceFields(getCodes()),
      entryField("Entry", { required: true })
    ],
    done: ({ about }) => about ? `Intel filed on ${findTarget(about)?.name ?? about}.` : `Intel logged to ${group.name}.`,
    run: ({ kind, about, text, ...values }) => {
      if (!about) return addEntry(group, kind, text, readProvenance(values));
      const record = findTarget(about);
      if (!record) throw new Error("No target file has that name. Choose one on file, or leave Individual empty.");
      return addTargetNote(record, text, readProvenance(values));
    }
  });

  const member = (group, role = MEMBER_ROLE) => openForm(group.name, {
    submitLabel: "Record member",
    note: `Choose an individual on file; a file opens when a trace is recorded. Their affiliation is set to ${group.name} and the change is logged to their file.`,
    fields: [{ ...TARGET_FIELDS.name, required: true }, { ...TARGET_FIELDS.role, value: role, options: listOf("role") }],
    done: ({ name }) => `${findTarget(name)?.name ?? name} recorded with ${group.name}.`,
    run: ({ name, role: chosen }) => {
      const record = findTarget(name);
      if (!record) throw new Error("No target file has that name.");
      const filed = group.members.some((entry) => entry.record === record && !entry.unverified);
      return updateTarget(record, { name: record.name, affiliation: filed ? record.affiliation : group.name, status: record.status, role: chosen });
    }
  });

  function location(group, current) {
    const save = {
      submitLabel: current ? "Save location" : "Add location",
      fields: [
        { name: "place", label: "Location", maxLength: 80, required: true, wide: true, value: current?.place ?? "" },
        { name: "district", label: "District", maxLength: 60, list: "watchtowerDistrictSuggestions", value: current?.district ?? "" },
        { name: "type", label: "Type", type: "select", value: current?.type, options: listOf("location", current?.type) },
        noteField("Notes")
      ],
      done: ({ place }) => `${place} saved.`,
      run: ({ place, district, type, text }) => addEntry(group, "LOCATION", text, { place, district, type })
    };
    if (!current) return openForm(group.name, save);
    dialog.open({
      kicker,
      title: current.place,
      blocks: [
        { type: "notes", notes: [current.note] },
        { type: "tabs", id: "group-location", heading: "Location", tabs: [
          { id: "update", label: "Update", block: dialog.form(confirmed(save)) },
          { id: "clear", label: "Clear", block: dialog.form(confirmed({ submitLabel: "Clear location", note: `Take ${current.place} off ${group.name}'s file? It stays in the file history.`, fields: [noteField("Reason", { required: true })], done: `${current.place} cleared.`, run: ({ text }) => addEntry(group, "LOCATION_CLEARED", text, { place: current.place }) })) }
        ] }
      ]
    });
  }

  function relation(group) {
    const others = getGroups().filter((other) => other.id !== group.id);
    if (!others.length) return say("Add another organization before recording a relation.");
    openForm(group.name, {
      submitLabel: "Record relation",
      note: "Recorded on both files.",
      fields: [{ name: "group", label: "Organization", type: "select", options: toOptions(others, (other) => other.name) }, { name: "stance", label: "Relation", type: "select", options: listOf("stance") }, noteField("Context")],
      done: "Relation recorded on both files.",
      run: ({ group: other, stance, text }) => addEntry(group, "RELATION", text, { group: Number(other), stance })
    });
  }

  const remove = (group) => openForm(group.name, { done: `${group.name} removed.`, ...removalForm("organization", "Cyberintelligence", () => write("watchtower_group_remove", { p_id: group.id })) });
  const run = (record, { label, block: { type, onSubmit, ...block } }) => openForm(record.name, { ...block, heading: label, done: `${record.name}: ${label.toLowerCase()} saved.`, run: onSubmit });

  return { edit, assess, intel, member, location, relation, remove, run };
}
