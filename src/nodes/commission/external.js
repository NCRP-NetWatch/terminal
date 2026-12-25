import { setOptions } from "../../ui/fields.js";
import { classificationField, markTag, readMark, recordMark } from "../../ui/classification.js";
import { actionBar, blockHeading as heading, codedPick, compose, countStrip, element, kickerOf, linkButton, part, recordHead, writeTo } from "../../ui/dom.js";
import { documentBlock, documentSheet, passage } from "../../ui/markdown.js";
import { documentField, excerpt } from "../../rules/markdown.js";
import { createPicker, keepRecord, placeChanged } from "../../ui/navigation.js";
import { historyBlock, notesList, timeline } from "../../ui/dialog.js";
import { recordRemoval, showField } from "../../ui/forms.js";
import { handover, lapsed } from "../../ui/responsibility.js";
import { fromWorldDateInput, fromWorldInput, getRelativeLabel, getWorldDateLabel, toWorldDateInput } from "../../rules/dates.js";
import { NONE, agentLabel, compareText, formatCount, noneShown, personOptions, plural, textMatcher, toOptions } from "../../rules/format.js";
import { entryField, noteField } from "../../rules/watchtower.js";
import { paperCode } from "../../rules/paperwork.js";
import { IN_FORCE, agreementCode, isActive, isProtective, partyKey, relationships, reviewDue } from "../../rules/agreements.js";
import { agentNode, factsOf } from "../../ui/projected.js";
import { projectedPage } from "../../ui/projection.js";
import { facing } from "./facing.js";

const GROUPS = ["Review due", "Needs a liaison", "Assigned", "Ended"];
const groupLabel = (party) => party.due.length ? GROUPS[0] : !party.active.length ? GROUPS[3] : party.active.some((row) => !row.lead || row.lead_lapsed) ? GROUPS[1] : GROUPS[2];

export function createExternal({ paperwork, personnel, getAccess, rootEl, dialog, can, write, getData, openLetter, composeLetter, openGroup, openTarget, openRecord }) {
  const searchEl = part(rootEl, "search");
  const viewEl = part(rootEl, "view");
  const inScope = (row) => [true, row.lead === getAccess().userId, reviewDue(row), row.status === IN_FORCE, !row.lead && isActive(row), isProtective(row)][Number(viewEl.value)];
  const addEl = part(rootEl, "add");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const say = writeTo(part(rootEl, "status"));
  const openForm = dialog.formIn(kickerOf(rootEl));
  const picker = createPicker({ keyOf: (party) => party.key, nameOf: (party) => party.name, onPick: showParty });
  const network = projectedPage({ key: "agreements", label: "Agreements and liaisons", bodyEl: listEl.closest(".journal"), actionsEl: addEl.parentElement, render: () => render() });
  let selected;
  let sought;
  const canManage = () => can("affairs.manage");
  const ownsLead = (row) => row.lead === getAccess().userId && row.can_assign;
  const canChange = (row) => canManage() && (row.status !== IN_FORCE || can("command.override"));
  const text = (key) => getAccess().text(key);
  const codeOf = (category, code) => getData().codes.of(category, code);
  const groupOf = (row) => getData().groups.find((group) => group.id === row.group_id);
  const dateLabel = (value) => getWorldDateLabel(value, "—");

  const COOPERATION_FIELDS = ["title", "party", "group", "lead", "contact"];
  const fields = (row) => [
    ...(row?.id ? [] : [
      { name: "kind", label: "Agreement type", type: "select", value: row?.kind, options: getData().codes.list("agreement_type") },
      { name: "target", label: "Protected runner", type: "select", searchable: true, required: true, options: [{ value: "", label: "Choose a target file" }, ...toOptions(getData().targets, (target) => target.name)] }
    ]),
    ...(isProtective(row) ? [] : [
      { name: "title", label: "Agreement", value: row?.title ?? "", maxLength: 120, required: true, wide: true },
      { name: "party", label: "Other party", value: row?.party ?? "", maxLength: 120, required: true },
      { name: "group", label: "Group on file", type: "select", searchable: true, value: row?.group_id ? String(row.group_id) : "", options: [NONE, ...toOptions(getData().groups, (group) => group.name)] }
    ]),
    { name: "status", label: "Standing", type: "select", value: row?.status, options: getData().codes.list("agreement_status").filter(({ value }) => value !== IN_FORCE || can("command.override")) },
    ...(isProtective(row) ? [] : [
      ...(row?.lead ? [] : [{ name: "lead", label: "NetWatch lead", type: "select", searchable: true, options: [{ value: "", label: "Unassigned" }, ...personOptions(getData().agents)] }]),
      { name: "contact", label: "Their point of contact", value: row?.contact ?? "", maxLength: 200 }
    ]),
    { name: "effective", label: "In force from", type: "date", value: toWorldDateInput(row?.effective_on) },
    { name: "review", label: "Review by", type: "date", value: toWorldDateInput(row?.review_on) },
    ...(!row?.id && can("classify.commission") ? [classificationField("agreements")] : []),
    noteField(isProtective(row) ? "Basis" : "Purpose or basis", { name: "purpose", value: row?.purpose ?? "", maxLength: 2000, rich: true }),
    documentField("terms", "Terms, scope, and period of authority", { value: row?.terms ?? "" })
  ];
  const showKind = (values, form) => {
    const protective = isProtective(values);
    showField(form, "target", protective);
    for (const name of COOPERATION_FIELDS) showField(form, name, !protective);
    const terms = form.elements.terms;
    const standard = text("commission.agreements.protective.terms");
    if (terms.value.trim() !== (protective ? "" : standard)) return;
    terms.value = protective ? standard : "";
    terms.dispatchEvent(new Event("reload"));
  };

  const saveArgs = (row, values) => ({ p_id: row?.id ?? null, p_kind: values.kind ?? null, p_target: values.target ? Number(values.target) : null, p_title: values.title ?? null, p_party: values.party ?? null, p_classification: readMark(values.classification) ?? null, p_group: values.group ? Number(values.group) : null, p_status: values.status, p_purpose: values.purpose, p_terms: values.terms, p_contact: values.contact ?? null, p_lead: values.lead || row?.lead || null, p_effective: fromWorldDateInput(values.effective), p_review: fromWorldDateInput(values.review), p_seen: row?.updated_at ?? null });
  const editNote = (row) => [
    row.status === IN_FORCE ? "The COMMAND Chief decides any change to an agreement in force (SOP H.3.2)." : "Changes are logged on the agreement.",
    row.protects?.length && `Moving it out of ${codeOf("agreement_status", IN_FORCE).label} returns ${plural(row.protects.length, "protected target")} to the default status.`
  ].filter(Boolean).join(" ");
  const partyOf = (row, values) => isProtective(values) ? getData().targets.find(({ id }) => String(id) === values.target)?.name ?? "" : values.party ?? row.party;
  const openEdit = (row, party) => openForm(row ? agreementCode(row.id) : "File agreement", { submitLabel: row ? "Save agreement" : "File agreement", note: row ? editNote(row) : text("commission.agreements.protective"), fields: fields(row ?? { party }), onChange: row ? undefined : showKind, run: (values) => write("commission_agreement_save", saveArgs(row, values), (id) => { selected = id; picker.select(partyKey({ party: partyOf(row, values) })); }) });
  const openContact = (row) => openForm(agreementCode(row.id), { submitLabel: "Log contact", fields: [{ name: "with", label: "Spoke with", maxLength: 120, value: row.contact ?? "" }, { name: "occurred", label: "When (Pacific)", type: "datetime-local" }, entryField("What was said or agreed", { required: true })], run: (values) => write("commission_agreement_contact", { p_id: row.id, p_text: values.text, p_with: values.with, p_occurred: values.occurred ? fromWorldInput(values.occurred) : null }) });
  const openRemove = (row) => openForm(agreementCode(row.id), recordRemoval("agreement", row, "agreement", { text, write }));

  const responsibility = (row) => ({ type: "agreements", id: row.id, seen: row.updated_at, title: `${agreementCode(row.id)} · ${row.title}`, label: "New NetWatch lead", holder: row.lead, userId: getAccess().userId, options: personOptions(getData().agents) });

  const responsibilities = (id) => getData().agreements.filter((row) => row.lead === id && row.can_assign).map(responsibility);

  const actions = (row) => compose("div", "record-actions",
    ...actionBar([
      ...(canManage() || ownsLead(row) ? [["Log contact", () => openContact(row)]] : []),
      ...(canChange(row) ? [[row.lead || isProtective(row) ? "Edit agreement" : "Assign liaison", () => openEdit(row)]] : []),
      ...(row.can_assign && row.lead ? [["Change lead", () => openForm(agreementCode(row.id), handover(responsibility(row), { text, write }))]] : []),
      ...(can("letters.write") ? [["Write letter", () => composeLetter(row.id)]] : []),
      ...(canChange(row) ? [["Remove", () => openRemove(row)]] : [])
    ]),
    paperwork.contextBar("agreement", row.id, `${agreementCode(row.id)} · ${row.party}`, { parentMark: row.classification, actionsOnly: true })
  );

  const history = (events, several) => timeline(events.map(({ row, at, note, letter, report }) => {
    const title = letter?.title ?? report?.title ?? codeOf("agreement_log", note.kind).label;
    const meta = [several && agreementCode(row.id), letter && "Letter", report && paperCode(report.id), note?.details?.with].filter(Boolean).join(" · ");
    return { title, addedAt: at, meta, text: note?.text, author: note?.author ?? report?.author.name,
      visual: markTag(report?.classification ?? letter?.classification), openLabel: `Open ${title}`,
      onOpen: letter ? () => openLetter(letter.id) : report && (() => paperwork.read(report)) };
  }), "No contacts, letters, or reports on file.");

  function agreementRecord(row, party) {
    const group = groupOf(row);
    const due = reviewDue(row);
    const protective = isProtective(row);
    const target = row.protects?.[0];
    const edits = (row.notes ?? []).filter((note) => note.kind === "EDIT").map((note) => ({ ...note, title: codeOf("agreement_log", note.kind).label, tone: "log" }));
    return [
      recordHead({ icon: "commission", kicker: `COMMISSION // ${codeOf("agreement_type", row.kind).label.toUpperCase()}`, title: row.title, code: agreementCode(row.id), meta: `Filed ${dateLabel(row.created_at)}`, mark: codeOf("agreement_status", row.status) }),
      facing({ role: "NetWatch", name: compose("span", "", personnel.link(row.lead, row.lead_name, row.lead_name ?? "No liaison assigned"), lapsed(row, text)) }, protective ? { role: "Protected runner", name: row.target_id ? linkButton(row.party, `Open target file for ${row.party}`, () => void openTarget(row.target_id).catch((error) => say(error.message))) : row.party, detail: target?.status } : { role: row.party, name: row.contact || "No point of contact" }),
      actions(row),
      documentSheet({
        key: "agreement-record",
        label: "AGREEMENT",
        facts: [
          { term: "Classification", description: recordMark("agreements", row, agreementCode(row.id), (args) => write("reclassify", args)) },
          { term: "In force from", description: dateLabel(row.effective_on) },
          { term: "Review by", description: row.review_on ? compose("span", "", dateLabel(row.review_on), element("small", "", due ? "Review due" : getRelativeLabel(row.review_on))) : "—", tone: due ? "warning" : undefined },
          { term: "Group on file", description: protective ? undefined : group ? linkButton(group.name, `Open intelligence file for ${group.name}`, () => void openGroup(group.id).catch((error) => say(error.message))) : "—" },
          { term: "Filed by", description: agentLabel(row.filer_name) }
        ],
        more: [
          ...passage(protective ? "BASIS" : "PURPOSE", row.purpose || "Not recorded.")
        ],
        main: [documentBlock({ label: "TERMS", title: `${agreementCode(row.id)} terms`, text: row.terms, empty: "No terms recorded." })],
        side: [
          heading(`ACTIVITY (${formatCount(party.events.length)})`), history(party.events, party.rows.length > 1),
          ...(row.protects && !protective ? [heading(`PROTECTS (${formatCount(row.protects.length)})`), notesList(row.protects.map((target) => ({ title: target.name, meta: target.status, onOpen: () => void openTarget(target.id).catch((error) => say(error.message)), openLabel: `Open target file for ${target.name}` })), "No target file names this agreement as its protection.")] : []),
          historyBlock("RECORD HISTORY", edits)
        ]
      })
    ];
  }

  function agreementPick(row, party) {
    const pick = codedPick({ title: row.title, code: agreementCode(row.id), tone: reviewDue(row) ? "warning" : codeOf("agreement_status", row.status).tone, detail: [codeOf("agreement_status", row.status).label, row.lead_name || "No liaison"].join(" · ") });
    pick.setAttribute("aria-pressed", String(row.id === selected));
    pick.addEventListener("click", () => { choose(row); showParty(party); placeChanged(); });
    return pick;
  }

  function showParty(party) {
    detailEl.hidden = !party;
    if (!party) return detailEl.replaceChildren();
    const row = party.rows.find(({ id }) => id === selected) ?? party.rows.find(inScope) ?? party.rows[0];
    selected = row.id;
    detailEl.replaceChildren(
      heading(party.name, ...(canManage() ? [["New agreement", () => openEdit(null, party.name)]] : [])),
      ...(party.rows.length > 1 ? [compose("div", "pick-list party-agreements", ...party.rows.map((other) => agreementPick(other, party)))] : []),
      ...agreementRecord(row, party)
    );
  }

  const tieOf = (row) => !isActive(row) ? "former" : isProtective(row) ? "allied" : row.status === IN_FORCE ? "associate" : "suspected";

  function networkOf(parties, emptyText) {
    const rows = parties.flatMap((party) => party.rows.filter(inScope).map((row) => ({ row, party })));
    const held = [...Map.groupBy(rows.filter(({ row }) => row.lead || isActive(row)), ({ row }) => row.lead ?? "")].toSorted(([a, one], [b, two]) => Boolean(a) - Boolean(b) || two.length - one.length);
    return {
      layout: "columns",
      emptyText,
      columns: [
        { id: "leads", label: "NetWatch lead", nodes: held.map(([id, entries]) => id
          ? agentNode({ user_id: id, agent_name: entries[0].row.lead_name }, { detail: plural(entries.length, "agreement"), open: personnel.canOpen(id) ? () => void personnel.open(id) : undefined })
          : { id: "open-lead", glyph: "open", name: "No liaison assigned", detail: plural(entries.length, "agreement"), tone: "warning" }) },
        { id: "agreements", label: "Agreement", nodes: rows.map(({ row }) => ({
          id: `agreement-${row.id}`, glyph: "paper", name: row.title, code: agreementCode(row.id), detail: [agreementCode(row.id), codeOf("agreement_status", row.status).label].join(" · "), tone: reviewDue(row) ? "warning" : codeOf("agreement_status", row.status).tone, text: excerpt(row.purpose ?? "", 220),
          facts: factsOf([["Type", codeOf("agreement_type", row.kind).label], ["In force from", row.effective_on && dateLabel(row.effective_on)], ["Review by", row.review_on && dateLabel(row.review_on)]]),
          open: () => openRecord(row.id, "commission", "external"), openLabel: "Open agreement"
        })) },
        { id: "parties", label: "Other party", nodes: parties.map((party) => ({ id: `party-${party.key}`, glyph: party.rows.every(isProtective) ? "runner" : "organization", name: party.name, detail: party.contacts.join(" · "), size: "lead", facts: factsOf([["Point of contact", party.contacts.join(", ")], ["Group on file", party.rows.map((row) => groupOf(row)?.name).find(Boolean)], ["Contacts, letters, and reports", party.events.length && formatCount(party.events.length)]]) })) }
      ],
      links: rows.flatMap(({ row, party }) => [
        ...(row.lead || isActive(row) ? [{ from: row.lead ? `agent-${row.lead}` : "open-lead", to: `agreement-${row.id}`, kind: "assigned", tone: row.lead ? undefined : "warning", words: ["Leads", "NetWatch lead"] }] : []),
        { from: `agreement-${row.id}`, to: `party-${party.key}`, kind: tieOf(row), words: [isProtective(row) ? "Protects" : "Agreed with", "Agreements"] }
      ]),
      names: { paper: "Agreement", organization: "Other party", runner: "Protected runner", open: "No liaison", assigned: "Lead", associate: "In force", suspected: "Not in force", former: "Ended", allied: "Protective agreement" }
    };
  }

  function render() {
    addEl.hidden = !canManage();
    const { agreements, notice } = getData();
    if (sought && !notice) select(sought);
    const parties = relationships(agreements, paperwork.records()).sort((a, b) => compareText(a.name, b.name));
    const matches = textMatcher(searchEl.value);
    const shown = parties.filter((party) => party.rows.some((row) => inScope(row) && matches([agreementCode(row.id), ...row.letters.map((letter) => letter.title), row.title, row.party, row.contact, row.purpose, row.terms, row.lead_name, groupOf(row)?.name])));
    countStrip([["Parties", parties.length], ["In force", agreements.filter((row) => row.status === IN_FORCE).length], ["Review due", agreements.filter(reviewDue).length], ["No liaison", agreements.filter((row) => isActive(row) && !row.lead).length]], part(rootEl, "stats"));
    picker.drawList(listEl, {
      groups: GROUPS.map((label) => ({ label, rows: shown.filter((party) => groupLabel(party) === label) })).filter(({ rows }) => rows.length),
      entry: (party) => codedPick({ title: party.name, detail: party.contacts.join(" · ") || party.leads.join(" · ") || "No point of contact", code: party.rows.length > 1 ? plural(party.rows.length, "agreement") : agreementCode(party.rows[0].id), tone: party.due.length ? "warning" : undefined }),
      emptyText: noneShown("agreements", agreements.length, notice)
    });
    network.show(() => networkOf(shown, noneShown("agreements", agreements.length, notice)));
  }

  const choose = (row) => {
    selected = row.id;
    picker.select(partyKey(row));
  };
  const byId = (id) => getData().agreements.find((row) => String(row.id) === String(id));
  const record = () => network.on ? null : sought ? { key: sought, label: "" } : picker.record() && { key: selected, label: agreementCode(selected) };

  function select(id) {
    network.at(id);
    sought = undefined;
    if (id === null) {
      selected = undefined;
      return picker.select(null);
    }
    viewEl.value = "0";
    searchEl.value = "";
    say("");
    if (getData().notice) sought = id;
    else if (byId(id)) choose(byId(id));
    else say("This agreement is no longer available.");
  }

  keepRecord(rootEl, { ...picker, record, select });
  setOptions(viewEl, ["All agreements", "My agreements", "Review due", "In force", "No liaison", "Protective agreements"].map((label, i) => ({ label, value: String(i) })));
  viewEl.addEventListener("input", render);
  searchEl.addEventListener("input", render);
  addEl.addEventListener("click", () => openEdit());

  paperwork.listen(() => { if (!rootEl.hidden) render(); });
  return { render, responsibilities, reset() { network.reset(); select(null); viewEl.value = "0"; searchEl.value = ""; say(""); render(); } };
}
