import { removalForm, revisionForm, showField } from "../../ui/forms.js";
import { openLinks } from "../../ui/links.js";
import { fromWorldDateInput, toWorldDateInput } from "../../rules/dates.js";
import { NONE, personOptions, toOptions } from "../../rules/format.js";
import { documentField } from "../../rules/markdown.js";
import { disciplineField, entryField, noteField, provenanceFields, readProvenance } from "../../rules/watchtower.js";
import { COMPARTMENT, GENERAL, MESSAGE, clearedFor, mayFile, scopeId, scopesFor, typesFor } from "../../rules/warren.js";

const PROVENANCE = ["reliability", "source", "occurred", "disciplines", "contact"];
const LINK_TABS = { record: "WARREN record", target: "Target file", group: "Organization", case: "Case", evidence: "Evidence", breach: "Breach" };
const READERS = [{ value: "", label: "Everyone who can open this record" }, { value: "restricted", label: "Agents named on it and program leadership" }];

export function createForms({ dialog, kicker, rpc, can, text, images, program, may, programOf, write, reveal, openRecord: openPage, getAccess }) {
  const open = (title, heading, block) => dialog.formIn(kicker)(title, { heading, ...block });
  const peopleFor = (scope) => personOptions(program().people.filter((person) => clearedFor(person, scope)));
  const nameOf = (scope) => scope ? program().programs.get(scope).name : `General ${GENERAL}`;
  const scopeField = (scopes, scope, label) => ({ name: "program", label, type: "select", value: String(scope ?? ""), options: scopes.map((id) => ({ value: String(id ?? ""), label: nameOf(id) })) });
  const options = (category, keep) => program().codes.list(category, keep);
  const specOf = (kind) => program().kinds.get(kind).spec;
  const namesOf = (record) => record.team.map((member) => member.user_id);

  function detailField(field, value) {
    const base = { name: field.name, label: field.protected ? `${field.label} (restricted)` : field.label, value: value ?? "" };
    if (field.kind === "code") return { ...base, type: "select", options: [NONE, ...options(field.category, value)] };
    if (field.kind === "date") return { ...base, type: "date", value: toWorldDateInput(value) };
    return field.kind === "long" ? entryField(base.label, { ...base, rows: 3, wide: true }) : { ...base, maxLength: 240, wide: true };
  }

  const limitOf = (compartment) => compartment && compartment !== COMPARTMENT.PROGRAM ? compartment : null;

  function startIn(scopes) {
    const own = program().people.find((person) => person.user_id === getAccess().userId)?.programs.map(({ id }) => id) ?? [];
    return own.find((id) => scopes.includes(id)) ?? scopes[0];
  }

  function openRecord(kind, { record, program: chosen, draft } = {}) {
    const { noun } = program().kinds.get(kind);
    const spec = specOf(kind);
    const full = record?.full ?? true;
    const scopes = record ? [] : scopesFor(program(), can, kind);
    const scope = record ? record.program : chosen === undefined ? startIn(scopes) : chosen;
    const held = record ? { ...record, body: undefined, team: namesOf(record) } : { ...draft, details: draft ? Object.fromEntries(spec.fields.map(({ name, kind: type }) => [name, type === "date" ? fromWorldDateInput(draft[name]) : draft[name]])) : {} };
    const others = scope && may("manage", scope) ? [...program().programs.values()].filter((row) => row.id !== scope && !row.retired_at) : [];
    const goals = program().codes.list("objective").filter((goal) => goal.program === scope);
    const fields = spec.fields.filter((field) => full || !field.protected);
    open(record?.code ?? `Add ${noun}`, record ? `Edit ${noun}` : `Add ${noun}`, {
      submitLabel: record ? "Save changes" : `Add ${noun}`,
      note: [text(`warren.record.${kind}`) || text("warren.record"), full && text("warren.compartment")].filter(Boolean).join(" "),
      fields: [
        ...(scopes.length > 1 ? [scopeField(scopes, scope, "Filed for")] : []),
        { name: "title", label: "Title", maxLength: 120, required: true, wide: true, value: held.title ?? "" },
        { name: "type", label: "Type", type: "select", options: typesFor(program(), kind, scope, record?.type).filter(({ value }) => record || mayFile(program(), can, kind, scope, value)), value: held.type ?? "" },
        ...(record ? [] : [{ name: "status", label: "Status", type: "select", options: options(`${kind}_status`), value: held.status ?? "" }]),
        ...(full ? [
          { name: "lead", label: spec.lead, type: "select", options: peopleFor(scope), value: held.lead ?? getAccess().userId },
          { name: "compartment", label: "Who may read it", type: "select", options: options("compartment", record?.compartment), value: held.compartment ?? COMPARTMENT.PROGRAM },
          { name: "team", label: spec.team, type: "checkboxes", options: peopleFor(scope), value: held.team ?? [] },
          ...(others.length ? [{ name: "shared", label: "Share with other programs, to read only", type: "checkboxes", options: others.map(({ id, name }) => ({ value: String(id), label: name })), value: (held.shared ?? []).map(String) }] : [])
        ] : []),
        ...(spec.objectives && goals.length ? [{ name: "objectives", label: "Program objectives", type: "checkboxes", options: goals, value: held.objectives ?? [] }] : []),
        ...(spec.disciplines ? disciplineField(program().codes, text, held.disciplines) : []),
        ...fields.map((field) => detailField(field, held.details[field.name])),
        ...(record ? [] : [documentField("body", spec.body, { value: held.body ?? "" })])
      ],
      onChange(values, form) {
        if (values.program !== undefined && scopeId(values.program) !== scope) return openRecord(kind, { program: scopeId(values.program), draft: values });
        for (const field of fields) if (field.only) showField(form, field.name, field.only.includes(values.type) || Boolean(record?.details[field.name]));
        if (others.length && full) showField(form, "shared", values.compartment === COMPARTMENT.PROGRAM);
      },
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
          p_compartment: limitOf(full ? values.compartment : record.compartment),
          p_program: scope,
          p_shared: others.length && full && !limitOf(values.compartment) ? values.shared.map(Number) : null,
          p_objectives: values.objectives ?? [],
          p_disciplines: values.disciplines ?? [],
          p_details: Object.fromEntries(fields.map((field) => [field.name, (field.kind === "date" ? fromWorldDateInput(values[field.name]) : values[field.name]) || null])),
          p_body: values.body || null,
          p_seen: record?.updated_at ?? null
        }, (id) => { saved = id; });
        if (!notice && !record) reveal(saved, kind);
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
    const contacts = program().records.filter((row) => row.kind === "contact" && !row.borrowed);
    open(record.code, "Log entry", {
      submitLabel: "Add entry",
      again: ["text", "image"],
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
    const removable = entry.own || may("manage", programOf(entry));
    const tabs = [
      ...(entry.certainty ? [{ id: "certainty", label: "Reassess", block: dialog.form({ submitLabel: "Save", note: "The history keeps the earlier assessment and your reason (SOP C.1.3).", fields: [{ name: "certainty", label: "How certain is it", type: "select", options: options("certainty", entry.details.certainty), value: entry.details.certainty }, reason], run: ({ certainty, text: why }) => change({ p_certainty: certainty, p_reason: why }) }) }] : []),
      ...(removable ? [{ id: "remove", label: "Remove", block: dialog.form({ submitLabel: "Remove entry", note: "The history keeps the removal and your reason (SOP C.1.3).", fields: [noteField("Reason")], run: ({ text: why }) => change({ p_remove: true, p_reason: why || null }) }) }] : [])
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

  const openTransfer = (record) => open(record.code, "Transfer to COMMISSION", {
    submitLabel: "Transfer to COMMISSION",
    note: text("warren.transfer"),
    fields: [
      entryField("Reason and open work", { required: true }),
      { name: "concerned", label: "Agents whose conduct the case concerns", type: "checkboxes", options: peopleFor(record.program).filter(({ value }) => value !== getAccess().userId) }
    ],
    run: async ({ text: reason, concerned }) => {
      let opened;
      const notice = await write("warren_transfer", { p_id: record.id, p_reason: reason, p_agents: concerned, p_seen: record.updated_at }, (id) => { opened = id; });
      if (!notice) openPage(opened, "commission", "cases");
      return notice;
    }
  });

  function actions(record) {
    const manages = record.compartment === COMPARTMENT.COMMAND ? can("warren.control") : record.can_manage;
    return [
      ...(record.can_edit ? [["Edit", () => openRecord(record.kind, { record })], ["Change status", () => openStatus(record)]] : []),
      ...(record.attention && record.can_answer ? [["Answer for leadership", () => openAttention(record, true)]] : []),
      ...(!record.attention && record.can_write ? [["Raise to leadership", () => openAttention(record, false)]] : []),
      ...(record.can_transfer ? [["Transfer to COMMISSION", () => openTransfer(record)]] : []),
      ...(manages ? [["Remove", () => open(record.code, `Remove ${program().kinds.get(record.kind).noun}`, { ...removalForm("record", "WARREN", ({ text: reason }) => write("warren_remove", { p_id: record.id, p_reason: reason })), fields: [noteField("Reason", { required: true })] })]] : [])
    ];
  }

  async function openRecordLinks(record, kinds = specOf(record.kind).links) {
    const owner = record.code ? { p_record: record.id } : { p_record: null, p_program: record.id };
    const taken = new Set(record.links.map((link) => `${link.kind}:${link.ref}`));
    const lists = await Promise.all(kinds.map((kind) => rpc("warren_linkable", { p_kind: kind }).catch(() => [])));
    openLinks(dialog, {
      kicker,
      title: record.code ?? record.name,
      id: "warren-links",
      heading: "Links",
      emptyText: "There is nothing you can link yet.",
      sources: kinds.map((kind, index) => ({
        id: kind,
        label: LINK_TABS[kind],
        submitLabel: "Link",
        note: text("warren.link"),
        options: lists[index].filter(({ value }) => !taken.has(`${kind}:${value}`) && !(kind === "record" && Number(value) === record.id)),
        columns: [{ name: "note", label: "Connection", maxLength: 240 }, ...(record.full ? [{ name: "protected", label: "Who may see the link", type: "select", options: READERS }] : [])],
        run: (rows) => write("warren_link", rows.map(({ ref, note, protected: hidden }) => ({ ...owner, p_kind: kind, p_ref: Number(ref), p_note: note || null, p_protected: Boolean(hidden) })))
      })),
      linked: toOptions(record.links, (link) => link.label ?? `${LINK_TABS[link.kind]} you cannot open`),
      unlink: (ids) => write("warren_link", ids.map((id) => ({ ...owner, p_kind: null, p_ref: null, p_remove: Number(id) })))
    });
  }

  return { actions, openRecord, openDocument, openStatus, openEntry, openChange, openLinks: openRecordLinks };
}
