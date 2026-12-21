import { createControl } from "../../ui/fields.js";
import { classificationField, reclassifyForm } from "../../ui/classification.js";
import { actionBar, blockHeading as heading, codedPick, compose, countStrip, element, kickerOf, linkButton, marking, part, readout, recordHead, writeTo } from "../../ui/dom.js";
import { documentBlock, documentSheet, passage } from "../../ui/markdown.js";
import { rail } from "../../ui/rails.js";
import { documentField } from "../../rules/markdown.js";
import { createPicker } from "../../ui/navigation.js";
import { historyBlock, notesList, timeline } from "../../ui/dialog.js";
import { removalForm } from "../../ui/forms.js";
import { fromWorldDateInput, fromWorldInput, getRelativeLabel, getWorldDateLabel, toWorldDateInput } from "../../rules/dates.js";
import { NONE, agentLabel, formatCount, groupByChoice, noneShown, personOptions, plural, textMatcher, toOptions } from "../../rules/format.js";
import { entryField, noteField } from "../../rules/watchtower.js";
import { paperCode } from "../../rules/paperwork.js";
import { agreementActivity, CLOSED_STANDINGS, IN_FORCE, agreementCode, reviewDue } from "../../rules/agreements.js";

export function createAgreements({ paperwork, getAccess, rootEl, dialog, can, text, write, getData, openLetter, composeLetter, openGroup, openTarget }) {
  const searchEl = part(rootEl, "search");
  const scope = createControl({ name: "agreement_scope", type: "select", options: ["All agreements", "My agreements", "Review due", "In force", "No liaison"].map((label, i) => ({ label, value: String(i) })) }, { label: "Agreement filter" });
  searchEl.after(scope);
  const inScope = (row) => [true, row.lead === getAccess().userId, reviewDue(row), row.status === IN_FORCE, !row.lead][Number(scope.value)];
  const addEl = part(rootEl, "add");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const say = writeTo(part(rootEl, "status"));
  const openForm = dialog.formIn(kickerOf(rootEl));
  const picker = createPicker({ keyOf: (row) => row.id, onPick: renderAgreement });
  const canManage = () => can("affairs.manage");
  const codeOf = (category, code) => getData().codes.of(category, code);
  const groupOf = (row) => getData().groups.find((group) => group.id === row.group_id);
  const dateLabel = (value) => getWorldDateLabel(value, "—");

  const fields = (row) => [
    { name: "title", label: "Agreement", value: row?.title ?? "", maxLength: 120, required: true, wide: true },
    { name: "party", label: "Other party", value: row?.party ?? "", maxLength: 120, required: true },
    { name: "group", label: "Group on file", type: "select", searchable: true, value: row?.group_id ? String(row.group_id) : "", options: [NONE, ...toOptions(getData().groups, (group) => group.name)] },
    { name: "status", label: "Standing", type: "select", value: row?.status, options: getData().codes.list("agreement_status").filter(({ value }) => value !== IN_FORCE || can("command.override") || row?.status === IN_FORCE) },
    { name: "lead", label: "NetWatch lead", type: "select", searchable: true, value: row?.lead ?? "", options: [{ value: "", label: "Unassigned" }, ...personOptions(getData().agents)] },
    { name: "contact", label: "Their point of contact", value: row?.contact ?? "", maxLength: 200 },
    { name: "effective", label: "In force from", type: "date", value: toWorldDateInput(row?.effective_on) },
    { name: "review", label: "Review by", type: "date", value: toWorldDateInput(row?.review_on) },
    ...(!row?.id && can("classify.callbox") ? [classificationField(getAccess(), "agreements")] : []),
    noteField("Purpose", { name: "purpose", value: row?.purpose ?? "", maxLength: 2000, rich: true }),
    documentField("terms", "Terms, scope, period of authority and any named protected runners", { value: row?.terms ?? "" })
  ];

  const saveArgs = (row, values) => ({ p_id: row?.id ?? null, p_title: values.title, p_party: values.party, p_classification: values.classification, p_group: values.group ? Number(values.group) : null, p_status: values.status, p_purpose: values.purpose, p_terms: values.terms, p_contact: values.contact, p_lead: values.lead || null, p_effective: fromWorldDateInput(values.effective), p_review: fromWorldDateInput(values.review), p_seen: row?.updated_at ?? null });
  const select = (id) => picker.select(id);

  const openEdit = (row, party) => openForm(row ? agreementCode(row.id) : "File agreement", { submitLabel: row ? "Save agreement" : "File agreement", note: row ? [row.status === IN_FORCE ? "SAC authority is required to save an agreement in force." : "Changes are logged on the agreement.", row.protects?.length && `Moving it out of ${codeOf("agreement_status", IN_FORCE).label} returns ${plural(row.protects.length, "protected target")} to the default status.`].filter(Boolean).join(" ") : "SAC can put an agreement in force here with effective and review dates.", fields: fields(row ?? { party }), run: (values) => write("callbox_agreement_save", saveArgs(row, values), select) });
  const openContact = (row) => openForm(agreementCode(row.id), { submitLabel: "Log contact", fields: [{ name: "with", label: "Spoke with", maxLength: 120, value: row.contact ?? "" }, { name: "occurred", label: "When (Pacific)", type: "datetime-local" }, entryField("What was said or agreed", { required: true })], run: (values) => write("callbox_agreement_contact", { p_id: row.id, p_text: values.text, p_with: values.with, p_occurred: values.occurred ? fromWorldInput(values.occurred) : null }) });
  const openRemove = (row) => openForm(agreementCode(row.id), removalForm("agreement", "the register", () => write("callbox_agreement_remove", { p_id: row.id, p_seen: row.updated_at })));

  function actions(row, full = false) {
    const options = [];
    if (canManage()) options.push(["Log contact", () => openContact(row)], [row.lead ? "Edit agreement" : "Assign liaison", () => openEdit(row)]);
    if (can("letters.write")) options.push(["Write letter", () => composeLetter(row.id)]);
    if (full && row.can_classify) options.push(["Reclassify", () => openForm(agreementCode(row.id), reclassifyForm(getAccess(), "agreements", row, (args) => write("reclassify", args)))]);
    if (full && canManage()) options.push(["Remove", () => openRemove(row)]);
    return [...actionBar(options), paperwork.contextBar("agreement", row.id, agreementCode(row.id) + " · " + row.party, { parentMark: row.classification, actionsOnly: true })];
  }

  function history(events, openAgreement) {
    return timeline(events.map(({ row, at, note, letter, report }) => {
      const title = letter?.title ?? report?.title ?? codeOf("agreement_log", note.kind).label;
      const meta = [openAgreement && agreementCode(row.id), letter && "Letter", report && paperCode(report.id), note?.details?.with].filter(Boolean).join(" · ");
      return { title, addedAt: at, meta, text: note?.text, author: note?.author ?? report?.author.name,
        visual: paperwork.marked(report?.classification ?? letter?.classification, row.classification), openLabel: "Open " + title,
        onOpen: letter ? () => openLetter(letter.id) : report ? () => paperwork.read(report) : openAgreement && (() => openAgreement(row.id)) };
    }), "No contacts, letters or reports on file.");
  }

  function renderAgreement(row) {
    detailEl.hidden = !row;
    if (!row) return detailEl.replaceChildren();
    const status = codeOf("agreement_status", row.status);
    const group = groupOf(row);
    const due = reviewDue(row);
    const spec = getAccess().classification(row.classification);
    const events = agreementActivity([row], paperwork.records());
    const edits = (row.notes ?? []).filter((note) => note.kind === "EDIT").map((note) => ({ ...note, title: codeOf("agreement_log", note.kind).label, tone: "log" }));
    detailEl.replaceChildren(
      recordHead({ icon: "callbox", kicker: "NETWATCH // CALLBOX // INTERCOOPERATION AGREEMENT", title: row.title, code: agreementCode(row.id), meta: `Filed ${dateLabel(row.created_at)}`, mark: status }),
      compose("p", "record-parties", element("span", "", "NetWatch"), element("span", "data-label", "and"), element("span", "", row.party), spec && marking(spec)),
      ...actions(row, true),
      documentSheet(
        rail("agreement-record", "agreement record", "stack case-rail",
          heading("AGREEMENT"),
          readout([
            { term: "Standing", description: status.label },
            { term: "In force from", description: dateLabel(row.effective_on) },
            { term: "Review by", description: row.review_on ? compose("span", "", dateLabel(row.review_on), element("small", "", due ? "Review due" : getRelativeLabel(row.review_on))) : "—", tone: due ? "warning" : undefined },
            { term: "NetWatch lead", description: row.lead_name ?? "Unassigned" },
            { term: "Their point of contact", description: row.contact || "—" },
            { term: "Group on file", description: group ? linkButton(group.name, `Open intelligence file for ${group.name}`, () => void openGroup(group).catch((error) => say(error.message))) : "—" },
            { term: "Filed by", description: agentLabel(row.filer_name) }
          ], "readout readout-stack"),
          ...passage("PURPOSE", row.purpose || "No purpose recorded.")
        ),
        [documentBlock({ label: "TERMS", title: `${agreementCode(row.id)} terms`, text: row.terms, empty: "No terms recorded." })],
        [
          heading(`ACTIVITY (${formatCount(events.length)})`), history(events),
          ...(row.protects ? [heading(`PROTECTS (${formatCount(row.protects.length)})`), notesList(row.protects.map((target) => ({ title: target.name, meta: target.status, onOpen: () => void openTarget(target.id).catch(console.error), openLabel: `Open target file for ${target.name}` })), "No target file names this agreement as its protection.")] : []),
          historyBlock("RECORD HISTORY", edits)
        ]
      )
    );
  }

  const entry = (row) => codedPick({ title: row.title, detail: [row.party, reviewDue(row) && "Review due"].filter(Boolean).join(" · "), code: agreementCode(row.id), tone: reviewDue(row) ? "warning" : codeOf("agreement_status", row.status).tone });

  function render() {
    part(rootEl, "intro").textContent = text("callbox.agreements");
    addEl.hidden = !canManage();
    const { agreements, codes, notice } = getData();
    const matches = textMatcher(searchEl.value);
    const shown = agreements.filter((row) => inScope(row) && matches([agreementCode(row.id), ...row.letters.map((letter) => letter.title), row.title, row.party, row.contact, row.purpose, row.terms, row.lead_name, groupOf(row)?.name]));
    const standings = codes.list("agreement_status");
    countStrip([...standings.filter(({ value }) => !CLOSED_STANDINGS.includes(value)).map(({ value, label }) => [label, agreements.filter((row) => row.status === value).length]), ["Review due", agreements.filter((row) => reviewDue(row)).length]], part(rootEl, "stats"));
    picker.drawList(listEl, { groups: groupByChoice(standings, shown), entry, emptyText: noneShown("agreements", agreements.length, notice) });
  }

  function reveal(id) {
    const row = getData().agreements.find((a) => a.id === id);
    if (!row) return say("This agreement is no longer available.");
    if (!inScope(row)) scope.value = "0";
    searchEl.value = "";
    say("");
    select(id);
    render();
  }

  scope.addEventListener("change", render);
  searchEl.addEventListener("input", render);
  addEl.addEventListener("click", () => openEdit());

  paperwork.listen(() => { if (!rootEl.hidden) render(); });
  return { render, reveal, actions, history, file: (party) => openEdit(null, party), reset() { scope.value = "0"; searchEl.value = ""; say(""); render(); } };
}
