import { removalForm, revisionForm, showField } from "../../ui/forms.js";
import { fromWorldDateInput, toWorldDateInput } from "../../rules/dates.js";
import { NONE, formatCount, personOptions, toOptions } from "../../rules/format.js";
import { documentField } from "../../rules/markdown.js";
import { disciplineField, entryField, noteField, provenanceFields, readProvenance } from "../../rules/watchtower.js";
import { COMPARTMENT, MESSAGE } from "../../rules/warren.js";

const PROVENANCE = ["reliability", "source", "occurred", "disciplines", "contact"];
const LINK_TABS = { record: "This program", target: "Target file", group: "Organization", case: "Case", evidence: "Evidence", breach: "Breach" };
const READERS = [{ value: "", label: "Everyone who can open this record" }, { value: "restricted", label: "Agents named on it and program leadership" }];

export function createForms({ dialog, kicker, rpc, can, text, images, program, write, reveal }) {
  const open = (title, heading, block) => dialog.formIn(kicker)(title, { heading, ...block });
  const people = () => personOptions(program().people);
  const options = (category, keep) => program().codes.list(category, keep);
  const specOf = (kind) => program().kinds.get(kind).spec;
  const namesOf = (record) => record.team.map((member) => member.user_id);

  function detailField(field, value) {
    const base = { name: field.name, label: field.protected ? `${field.label} (restricted)` : field.label, value: value ?? "" };
    if (field.kind === "code") return { ...base, type: "select", options: [NONE, ...options(field.category, value)] };
    if (field.kind === "date") return { ...base, type: "date", value: toWorldDateInput(value) };
    return field.kind === "long" ? entryField(base.label, { ...base, rows: 3, wide: true }) : { ...base, maxLength: 240, wide: true };
  }

  function openRecord(kind, record) {
    const { noun } = program().kinds.get(kind);
    const spec = specOf(kind);
    const full = record?.full ?? true;
    const fields = spec.fields.filter((field) => full || !field.protected);
    open(record?.code ?? `Add ${noun}`, record ? `Edit ${noun}` : `Add ${noun}`, {
      submitLabel: record ? "Save changes" : `Add ${noun}`,
      note: [text(`warren.record.${kind}`) || text("warren.record"), full && text("warren.compartment")].filter(Boolean).join(" "),
      fields: [
        { name: "title", label: "Title", maxLength: 120, required: true, wide: true, value: record?.title ?? "" },
        { name: "type", label: "Type", type: "select", options: options(`${kind}_type`, record?.type), value: record?.type ?? "" },
        ...(record ? [] : [{ name: "status", label: "Status", type: "select", options: options(`${kind}_status`) }]),
        ...(full ? [
          { name: "lead", label: spec.lead, type: "select", options: people(), value: record?.lead ?? "" },
          { name: "compartment", label: "Who may read it", type: "select", options: options("compartment", record?.compartment), value: record?.compartment ?? COMPARTMENT.PROGRAM },
          { name: "team", label: spec.team, type: "checkboxes", options: people(), value: record ? namesOf(record) : [] }
        ] : []),
        ...(spec.objectives ? [{ name: "objectives", label: "Program objectives", type: "checkboxes", options: options("objective"), value: record?.objectives ?? [] }] : []),
        ...(spec.disciplines ? disciplineField(program().codes, text, record?.disciplines) : []),
        ...fields.map((field) => detailField(field, record?.details[field.name])),
        ...(record ? [] : [documentField("body", spec.body)])
      ],
      onChange: ({ type }, form) => { for (const field of fields) if (field.only) showField(form, field.name, field.only.includes(type) || Boolean(record?.details[field.name])); },
      run: async (values) => {
        let saved;
        const notice = await write("warren_save", {
          p_id: record?.id ?? null,
          p_kind: kind,
          p_title: values.title,
          p_type: values.type,
          p_status: values.status ?? record.status,
          p_lead: full ? values.lead : record.lead,
          p_team: full ? values.team : namesOf(record),
          p_compartment: full ? values.compartment : record.compartment ?? COMPARTMENT.PROGRAM,
          p_objectives: values.objectives ?? [],
          p_disciplines: values.disciplines ?? [],
          p_details: Object.fromEntries(fields.map((field) => [field.name, (field.kind === "date" ? fromWorldDateInput(values[field.name]) : values[field.name]) || null])),
          p_body: values.body || null,
          p_seen: record?.updated_at ?? null
        }, (id) => { saved = id; });
        if (!notice && !record) reveal(saved, { kind });
        return notice;
      }
    });
  }

  const openDocument = (record) => open(record.code, specOf(record.kind).body, revisionForm({
    submitLabel: "Save",
    field: documentField("text", specOf(record.kind).body, { required: true }),
    base: record.body,
    save: (body, base) => write("warren_document", { p_id: record.id, p_text: body, p_base: base })
  }));

  function openEntry(record) {
    const entries = new Map(specOf(record.kind).entries.filter((entry) => entry.code !== MESSAGE && (!entry.manage || record.can_manage)).map((entry) => [entry.code, entry]));
    const contacts = program().records.filter((row) => row.kind === "contact");
    open(record.code, "Log entry", {
      submitLabel: "Add entry",
      note: text("warren.entry"),
      fields: [
        { name: "kind", label: "Entry type", type: "select", options: options("entry").filter(({ value }) => entries.has(value)) },
        ...(record.full ? [{ name: "restricted", label: "Who may read it", type: "select", options: READERS, wide: true }] : []),
        { name: "certainty", label: "How certain is it", type: "select", options: options("certainty") },
        ...provenanceFields(program().codes, text),
        { name: "contact", label: "Contact on file", type: "select", options: [NONE, ...toOptions(contacts, (row) => row.title)] },
        entryField("Entry", { required: true }),
        images.field()
      ],
      onChange: ({ kind, restricted }, form) => {
        const entry = entries.get(kind);
        for (const name of PROVENANCE) if (form.querySelector(`[name="${name}"]`)) showField(form, name, Boolean(entry.provenance));
        showField(form, "certainty", Boolean(entry.certainty));
        showField(form, "image", !restricted);
        form.querySelector(".form-note").textContent = entry.attention ? text("warren.incident") : [text("warren.entry"), entry.provenance && text("warren.source")].filter(Boolean).join(" ");
      },
      run: async ({ kind, restricted, certainty, contact, text: body, image, ...values }) => {
        const entry = entries.get(kind);
        const imageId = image ? await images.upload({ kind: "warren", id: record.id, file: image }) : null;
        return write("warren_entry", {
          p_record: record.id,
          p_kind: kind,
          p_text: body,
          p_restricted: Boolean(restricted),
          p_image: imageId,
          p_details: entry.provenance ? { ...readProvenance(values), contact: contact || null } : entry.certainty ? { certainty } : {}
        });
      }
    });
  }

  function openChange(entry, note) {
    const change = (args) => write("warren_entry_change", { p_id: entry.id, ...args });
    const reason = noteField("Reason", { required: true });
    const removable = entry.own || can("warren.manage");
    const tabs = [
      ...(entry.certainty ? [{ id: "certainty", label: "Reassess", block: dialog.form({ submitLabel: "Save", note: "The history keeps the earlier assessment and your reason.", fields: [{ name: "certainty", label: "How certain is it", type: "select", options: options("certainty", entry.details.certainty), value: entry.details.certainty }, reason], run: ({ certainty, text: why }) => change({ p_certainty: certainty, p_reason: why }) }) }] : []),
      ...(removable ? [{ id: "remove", label: "Remove", block: dialog.form({ submitLabel: "Remove entry", note: "The history keeps that the entry was removed, and your reason.", fields: [noteField("Reason")], run: ({ text: why }) => change({ p_remove: true, p_reason: why || null }) }) }] : [])
    ];
    dialog.open({ kicker, title: entry.label, blocks: [{ type: "notes", notes: [note] }, tabs.length > 0 && { type: "tabs", id: "warren-entry", heading: "Entry", tabs }] });
  }

  const openStatus = (record) => open(record.code, "Change status", {
    submitLabel: "Change status",
    fields: [{ name: "status", label: "Status", type: "select", options: options(`${record.kind}_status`).filter(({ value }) => value !== record.status) }, noteField("What changed", { maxLength: 5000 })],
    run: ({ status, text: note }) => write("warren_status", { p_id: record.id, p_status: status, p_text: note || null })
  });

  const openAttention = (record, clear) => open(record.code, clear ? "Answer for leadership" : "Raise to leadership", {
    submitLabel: clear ? "Record decision" : "Raise to leadership",
    note: text(clear ? "warren.acknowledge" : "warren.attention"),
    fields: [noteField(clear ? "Decision" : "What leadership needs to know", { required: true })],
    run: ({ text: note }) => write("warren_attention", { p_id: record.id, p_text: note, p_clear: clear })
  });

  function actions(record) {
    const spec = specOf(record.kind);
    const command = record.compartment === COMPARTMENT.COMMAND || spec.control;
    const manages = command ? can("warren.control") : record.can_manage;
    return [
      ...(record.can_edit ? [["Edit", () => openRecord(record.kind, record)], ["Change status", () => openStatus(record)]] : []),
      ...(record.attention && manages ? [["Answer for leadership", () => openAttention(record, true)]] : []),
      ...(!record.attention && !spec.control && can("warren.write") ? [["Raise to leadership", () => openAttention(record, false)]] : []),
      ...(manages ? [["Remove", () => open(record.code, `Remove ${program().kinds.get(record.kind).noun}`, { ...removalForm("record", "WARREN", ({ text: reason }) => write("warren_remove", { p_id: record.id, p_reason: reason })), fields: [noteField("Reason", { required: true })] })]] : [])
    ];
  }

  function openTask(task, record = null) {
    const save = (args) => write("warren_task", { p_id: task?.id ?? null, ...args });
    const edit = {
      submitLabel: task ? "Save assignment" : "Add assignment",
      fields: [
        { name: "text", label: "Assignment", maxLength: 300, required: true, wide: true, value: task?.text ?? "" },
        { name: "assignee", label: "Assigned to", type: "select", options: [{ value: "", label: "Nobody yet" }, ...people()], value: task?.assignee ?? "" },
        { name: "due", label: "Due", type: "date", value: toWorldDateInput(task?.due) }
      ],
      run: ({ text: body, assignee, due }) => save({ p_record: record?.id ?? null, p_text: body, p_assignee: assignee || null, p_due: fromWorldDateInput(due) })
    };
    const title = record?.code ?? "Program assignment";
    if (!task) return open(title, "Add assignment", edit);
    dialog.open({ kicker, title, blocks: [{ type: "tabs", id: "warren-task", heading: "Assignment", tabs: [{ id: "edit", label: "Edit", block: dialog.form(edit) }, { id: "remove", label: "Remove", block: dialog.form(removalForm("assignment", "WARREN", () => save({ p_remove: true }), "Remove this assignment? The history keeps the record.")) }] }] });
  }

  async function openLinks(record) {
    const kinds = specOf(record.kind).links;
    const taken = new Set(record.links.map((link) => `${link.kind}:${link.ref}`));
    const lists = await Promise.all(kinds.map((kind) => rpc("warren_linkable", { p_kind: kind }).catch(() => [])));
    const linkTab = (kind, rows) => ({ id: kind, label: LINK_TABS[kind], block: dialog.form({
      submitLabel: "Link",
      note: text("warren.link"),
      fields: [
        { name: "ref", label: LINK_TABS[kind], type: "select", options: rows, searchable: true, required: true, wide: true },
        { name: "note", label: "Connection", maxLength: 240, wide: true },
        ...(record.full ? [{ name: "protected", label: "Who may see the link", type: "select", options: READERS, wide: true }] : [])
      ],
      run: ({ ref, note, protected: hidden }) => write("warren_link", { p_record: record.id, p_kind: kind, p_ref: Number(ref), p_note: note || null, p_protected: Boolean(hidden) })
    }) });
    const tabs = kinds.map((kind, index) => [kind, lists[index].filter(({ value }) => !taken.has(`${kind}:${value}`) && !(kind === "record" && Number(value) === record.id))]).filter(([, rows]) => rows.length).map(([kind, rows]) => linkTab(kind, rows));
    if (record.links.length) tabs.push({ id: "unlink", label: `Unlink (${formatCount(record.links.length)})`, block: dialog.form({
      submitLabel: "Unlink",
      fields: [{ name: "link", label: "Link", type: "select", options: toOptions(record.links, (link) => link.label ?? `${LINK_TABS[link.kind]} you cannot open`), wide: true }],
      run: ({ link }) => write("warren_link", { p_record: record.id, p_kind: null, p_ref: null, p_remove: Number(link) })
    }) });
    dialog.open({ kicker, title: record.code, blocks: [tabs.length ? { type: "tabs", id: "warren-links", heading: "Links", tabs } : { type: "facts", items: [{ label: "Links", value: "There is nothing you can link yet.", wide: true }] }] });
  }

  return { actions, openRecord, openDocument, openEntry, openChange, openTask, openLinks };
}
