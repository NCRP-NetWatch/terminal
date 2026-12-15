import { cell, codedPick, countStrip, element, kickerOf, part, statusCell, writeTo } from "../../ui/dom.js";
import { createPicker, focusPressed } from "../../ui/navigation.js";
import { removalForm } from "../../ui/forms.js";
import { fromWorldDateInput, fromWorldInput, getWorldDateLabel, toWorldDateInput } from "../../rules/dates.js";
import { NONE, agentLabel, clipText, formatCount, groupByChoice, noneShown, personOptions, textMatcher, toOptions } from "../../rules/format.js";
import { noteField } from "../../rules/watchtower.js";
import { CLOSED_STANDINGS, agreementCode, agreementTitle, reviewDue } from "../../rules/collator.js";

export function createAgreements({ rootEl, dialog, can, clearance, text, write, getData, openLetter, composeLetter, openGroup }) {
  const searchEl = part(rootEl, "search");
  const addEl = part(rootEl, "add");
  const tableEl = part(rootEl, "list");
  const say = writeTo(part(rootEl, "status"));
  const kicker = kickerOf(rootEl);
  const picker = createPicker({ keyOf: (row) => row.id, onPick: () => {} });
  const canManage = () => can("collator.manage");
  const codeOf = (category, code) => getData().codes.of(category, code);
  const groupOf = (row) => getData().groups.find((group) => group.id === row.group_id);
  const dateLabel = (value) => getWorldDateLabel(value, "—");

  const fields = (row) => [
    { name: "title", label: "Agreement", value: row?.title ?? "", maxLength: 120, required: true, wide: true },
    { name: "party", label: "Other party", value: row?.party ?? "", maxLength: 120, required: true },
    { name: "group", label: "Group on file", type: "select", value: row?.group_id ? String(row.group_id) : "", options: [NONE, ...toOptions(getData().groups, (group) => group.name)] },
    { name: "status", label: "Standing", type: "select", value: row?.status, options: getData().codes.list("agreement_status") },
    { name: "lead", label: "NetWatch lead", type: "select", value: row?.lead ?? "", options: [{ value: "", label: "Unassigned" }, ...personOptions(getData().agents)] },
    { name: "contact", label: "Their point of contact", value: row?.contact ?? "", maxLength: 200 },
    { name: "effective", label: "In force from", type: "date", value: toWorldDateInput(row?.effective_on) },
    { name: "review", label: "Review by", type: "date", value: toWorldDateInput(row?.review_on) },
    noteField("Purpose: what each side wants from it", { name: "purpose", value: row?.purpose ?? "", maxLength: 2000 }),
    { name: "terms", label: "Terms", type: "textarea", rows: 8, maxLength: 8000, value: row?.terms ?? "" }
  ];

  const saveArgs = (row, values) => ({ p_id: row?.id ?? null, p_title: values.title, p_party: values.party, p_group: values.group ? Number(values.group) : null, p_status: values.status, p_purpose: values.purpose, p_terms: values.terms, p_contact: values.contact, p_lead: values.lead || null, p_effective: fromWorldDateInput(values.effective), p_review: fromWorldDateInput(values.review), p_seen: row?.updated_at ?? null });

  const openNew = () => dialog.formIn(kicker)("File agreement", { submitLabel: "File agreement", note: "Every later change is logged on the agreement.", fields: fields(), run: (values) => write("collator_agreement_save", saveArgs(null, values), (id) => picker.select(id)) });

  function openDossier(row) {
    const status = codeOf("agreement_status", row.status);
    const group = groupOf(row);
    const notes = (row.notes ?? []).map((note) => ({ ...note, title: [codeOf("agreement_log", note.kind).label, note.details?.with].filter(Boolean).join(" · "), meta: note.details?.occurred ? `Happened ${getWorldDateLabel(note.details.occurred)}` : "", tone: note.kind === "EDIT" ? "log" : "case" }));
    dialog.open({
      kicker,
      title: agreementTitle(row),
      layout: "dossier",
      clearance: clearance("collator.view"),
      tags: [{ label: status.label, tone: status.tone }, ...(reviewDue(row) ? [{ label: "Review due", tone: "warning" }] : [])],
      stats: [{ label: "Contacts", value: formatCount(notes.filter((note) => note.kind === "CONTACT").length) }, { label: "Letters", value: formatCount(row.letters.length) }, { label: "Review by", value: dateLabel(row.review_on) }],
      blocks: [
        { type: "facts", area: "aside", heading: "Agreement", items: [
          { label: "Other party", value: row.party },
          { label: "Group on file", value: group?.name ?? "—" },
          { label: "Their point of contact", value: row.contact || "—" },
          { label: "NetWatch lead", value: row.lead_name ?? "Unassigned" },
          { label: "In force from", value: dateLabel(row.effective_on) },
          { label: "Filed by", value: agentLabel(row.filer_name) }
        ] },
        ...(group ? [{ type: "actions", area: "aside", actions: [["Open intelligence file", () => openGroup(group)]] }] : []),
        { type: "notes", area: "aside", heading: "Letters", emptyText: "No letters filed against this agreement.", notes: row.letters.map((letter) => ({ title: letter.title, addedAt: letter.created_at, onOpen: () => openLetter(letter.id), openLabel: `Open ${letter.title}` })) },
        { type: "facts", area: "main", heading: "Purpose and terms", items: [{ label: "Purpose", value: row.purpose || "—", wide: true }, { label: "Terms", value: row.terms || "No terms recorded.", wide: true }] },
        { type: "notes", area: "main", timeline: true, heading: "Contact log", emptyText: "Nothing logged.", notes: notes.reverse() },
        { type: "tabs", id: "agreement-ops", area: "ops", heading: "Operations", tabs: [
          { id: "contact", label: "Log contact", block: dialog.form({ submitLabel: "Log contact", fields: [{ name: "with", label: "Spoke with", maxLength: 120, value: row.contact ?? "" }, { name: "occurred", label: "When (Pacific)", type: "datetime-local" }, noteField("What was said or agreed", { required: true, maxLength: 2000 })], run: (values) => write("collator_agreement_contact", { p_id: row.id, p_text: values.text, p_with: values.with, p_occurred: values.occurred ? fromWorldInput(values.occurred) : null }) }) },
          ...(can("letters.write") ? [{ id: "letter", label: "Write letter", block: { type: "actions", actions: [["Write a letter for this agreement", () => composeLetter(row.id)]] } }] : []),
          ...(canManage() ? [
            { id: "edit", label: "Edit", block: dialog.form({ submitLabel: "Save agreement", note: "Changes are logged on the agreement.", fields: fields(row), run: (values) => write("collator_agreement_save", saveArgs(row, values)) }) },
            { id: "remove", label: "Remove", block: dialog.form(removalForm("agreement", "the register", () => write("collator_agreement_remove", { p_id: row.id, p_seen: row.updated_at }))) }
          ] : [])
        ] }
      ]
    });
  }

  const entry = (row) => {
    const node = codedPick({ title: row.title, detail: row.party, code: agreementCode(row.id), tone: codeOf("agreement_status", row.status).tone });
    node.addEventListener("click", () => openDossier(row));
    return node;
  };

  function render() {
    part(rootEl, "intro").textContent = text(canManage() ? "collator.agreements.manage" : "collator.agreements");
    addEl.hidden = !canManage();
    const { agreements, codes, notice } = getData();
    const matches = textMatcher(searchEl.value);
    const shown = agreements.filter((row) => matches([agreementCode(row.id), row.title, row.party, row.contact, row.purpose, row.terms, row.lead_name, groupOf(row)?.name]));
    const standings = codes.list("agreement_status");
    countStrip([...standings.filter(({ value }) => !CLOSED_STANDINGS.includes(value)).map(({ value, label }) => [label, agreements.filter((row) => row.status === value).length]), ["Review due", agreements.filter((row) => reviewDue(row)).length]], part(rootEl, "stats"));
    picker.drawTable(tableEl, {
      head: ["Agreement", "Standing", "NetWatch lead", "Review by", "Last contact"],
      groups: groupByChoice(standings, shown),
      entry,
      cells: (row) => {
        const last = (row.notes ?? []).findLast((note) => note.kind === "CONTACT");
        const status = codeOf("agreement_status", row.status);
        return [statusCell(status.label, status.tone), cell(row.lead_name ?? "Unassigned"), cell(reviewDue(row) ? element("strong", "", dateLabel(row.review_on)) : dateLabel(row.review_on), "ledger-fit"), cell(last ? `${getWorldDateLabel(last.addedAt)} · ${clipText(last.text, 90)}` : "—", "ledger-note")];
      },
      emptyText: noneShown("agreements", agreements.length, notice)
    });
  }

  function reveal(id) {
    const row = getData().agreements.find((agreement) => agreement.id === id);
    searchEl.value = "";
    say("");
    if (row) openDossier(row);
  }

  searchEl.addEventListener("input", render);
  addEl.addEventListener("click", openNew);

  return { render, reveal, openDossier, focus: () => focusPressed(tableEl), reset() { searchEl.value = ""; say(""); render(); } };
}
