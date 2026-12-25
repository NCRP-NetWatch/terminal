import { actionBar, blockHeading, cell, codedPick, compose, dataTable, element, linkButton, part, recordHead, tag } from "../../ui/dom.js";
import { timeline } from "../../ui/dialog.js";
import { documentSheet } from "../../ui/markdown.js";
import { sendEach } from "../../db.js";
import { recordRemoval, showField } from "../../ui/forms.js";
import { createPicker, keepRecord } from "../../ui/navigation.js";
import { fromWorldInputKeeping, getWorldDateLabel, getWorldDateTimeLabel, toWorldInput } from "../../rules/dates.js";
import { caseChoices, outsideCommission } from "../../rules/cases.js";
import { agentLabel, codedTitle, formatCount, formatList, groupByChoice, personOptions, plural, toOptions } from "../../rules/format.js";
import { entryField, noteField } from "../../rules/watchtower.js";
import { CUSTODY, EVIDENCE_VIEWS, evidenceCode, handoverLapsed, withCount } from "../../rules/armory.js";
import { createStockSection, wholeNumber } from "../../ui/stock-section.js";

const SOURCES = "depotEvidenceSources";

export function createEvidenceSection(context) {
  const { rootEl, data, rpc, text, can, sees, images, canManage, openCase, openTarget, personnel } = context;
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const codes = () => data.evidence.codes;
  const picker = createPicker({ keyOf: (row) => row.id, nameOf: evidenceCode, onPick: renderRecord });
  const cases = () => outsideCommission(data.evidence.cases, sees);
  const findCase = (id) => [...cases(), ...data.evidence.moved].find((entry) => entry.id === id);
  const caseOf = (row) => findCase(row.case_id);
  const custodian = (row) => row.status === CUSTODY.CLOSED ? "—" : row.holder ? agentLabel(row.holder_name) : "DEPOT";
  const titleOf = (row) => withCount(row.title, row.quantity);

  const canAdd = () => data.evidence.agents.some(({ user_id: id }) => id === context.getAccess().userId);

  const section = createStockSection({
    ...context,
    noun: "evidence",
    views: EVIDENCE_VIEWS,
    searchFields: (row) => [evidenceCode(row), row.title, row.source, row.holder_name, row.filer_name, caseOf(row)?.code, codes().label("evidence_kind", row.kind), ...row.notes.map((note) => note.text)],
    getRows: () => data.evidence.rows,
    stats: (rows) => codes().all("evidence_status").map(({ value, label }) => [label, rows.filter((row) => row.status === value).length]),
    draw: (shown, emptyText) => picker.drawList(listEl, { groups: groupByChoice(codes().all("evidence_status"), shown), entry: recordEntry, emptyText }),
    canAdd,
    onAdd: () => openSubmit()
  });

  const recordEntry = (row) => codedPick({ title: titleOf(row), detail: [codes().of("evidence_kind", row.kind).label, custodian(row), handoverLapsed(row) && "Handover overdue"].filter(Boolean).join(" · "), code: evidenceCode(row), tone: handoverLapsed(row) ? "danger" : codes().of("evidence_status", row.status).tone });
  const openChange = (row, change) => section.openChange(titleOf(row), { code: evidenceCode(row), reasonLabel: null, ...change });

  const caseField = (row, preset) => {
    const held = row?.case_id ?? preset?.case;
    const [none, ...options] = caseChoices(cases().filter((entry) => entry.status !== "CLOSED"), held, findCase);
    return { name: "case", label: "Case", type: "select", wide: true, value: String(held ?? ""), options: [row?.linked && !row.case_id ? { value: "", label: "Linked to a case you cannot open" } : none, ...options] };
  };
  const itemColumns = (row) => [
    { name: "kind", label: "Type", type: "select", required: true, value: row?.kind ?? "", options: [{ value: "", label: "Choose type" }, ...codes().list("evidence_kind", row?.kind)] },
    { name: "title", label: "Item", maxLength: 160, required: true, value: row?.title ?? "" },
    { name: "quantity", label: "Quantity", type: "number", min: 1, max: 9999, step: 1, required: true, value: String(row?.quantity ?? 1) }
  ];
  const seizureFields = (row, preset) => [
    { name: "source", label: "Taken from", maxLength: 160, list: SOURCES, value: row?.source ?? preset?.source ?? "" },
    { name: "seized", label: "Taken at (Pacific)", type: "datetime-local", required: true, value: toWorldInput(row?.seized_at ?? preset?.seized ?? new Date().toISOString()) },
    caseField(row, preset)
  ];
  const saveArgs = (values, row) => ({
    p_id: row?.id ?? null, p_kind: values.kind, p_title: values.title, p_quantity: wholeNumber(values.quantity), p_source: values.source, p_case: values.case ? Number(values.case) : null,
    p_seized: fromWorldInputKeeping(values.seized, row?.seized_at), p_note: values.note, p_seen: row?.updated_at ?? null
  });
  const uploadTo = (id, caption) => (file) => images.upload({ kind: "evidence", id, file, caption });

  const openSubmit = (preset) => section.openChange("Submit evidence", {
    submitLabel: "Submit evidence",
    note: `${text("depot.evidence.submit")} Photos of several items are added on the record of each item.`,
    reasonLabel: null,
    fields: [
      { name: "items", label: "Items taken together", type: "rows", addLabel: "Add item", required: true, columns: itemColumns() },
      ...seizureFields(null, preset),
      entryField("Where and how it was taken", { name: "note", required: true, maxLength: 2000 }),
      images.field("Photos", { profile: "evidence", multiple: true })
    ],
    onChange: ({ items }, form) => showField(form, "image", items.length < 2),
    async run({ items, image: files, ...seizure }) {
      const ids = [];
      await sendEach(rpc, "depot_evidence_save", items.map((item) => saveArgs({ ...item, ...seizure })), (id) => ids.push(id));
      picker.select(ids[0]);
      const missed = ids.length === 1 && files.length > 0 && await images.each(files, uploadTo(ids[0])).catch((error) => error.message);
      return { ids, missed };
    },
    done: ({ items }, { ids, missed }) => [
      `${formatList(items.map(({ title }, index) => `${evidenceCode({ id: ids[index] })} · ${title}`))} ${canManage() ? "recorded in DEPOT" : "submitted. Hand the evidence to DEPOT when you can"}.`,
      missed && `Photos: ${missed}`
    ].filter(Boolean).join(" ")
  });

  const openEdit = (row) => openChange(row, {
    submitLabel: "Save evidence",
    fields: [...itemColumns(row), ...seizureFields(row), noteField("Reason for the change", { name: "note" })],
    run: (values) => rpc("depot_evidence_save", saveArgs(values, row)),
    done: ({ title }) => `${evidenceCode(row)} · ${title} saved.`
  });

  function openMove(row, step, status, { fields = [], done, ...change }) {
    const together = data.evidence.rows.filter((other) => other !== row && other.status === row.status && (row.case_id ? other.case_id === row.case_id : other.holder && other.holder === row.holder) && stepsFor(other).some(([label]) => label === step));
    const moving = ({ also = [] }) => [String(row.id), ...also].map((id) => data.evidence.rows.find((entry) => String(entry.id) === id)).filter((entry) => entry?.status === row.status);
    openChange(row, {
      ...change,
      submitLabel: step,
      fields: [...fields, ...(together.length ? [{ name: "also", label: `${step} with it`, type: "checkboxes", options: toOptions(together, (other) => `${evidenceCode(other)} · ${titleOf(other)}`) }] : [])],
      async run(values) {
        const items = moving(values);
        await sendEach(rpc, "depot_evidence_move", items.map((item) => ({ p_id: item.id, p_status: status, p_text: values.text, p_holder: values.holder ?? null, p_outcome: values.outcome ?? null, p_seen: item.updated_at })));
        return formatList(items.map(evidenceCode));
      },
      done: (values, codes) => `${codes} ${done(values)}.`
    });
  }
  const openReceive = (row) => openMove(row, "Receive", CUSTODY.HELD, { note: `From ${custodian(row)} to DEPOT.`, fields: [entryField("Condition or remarks")], done: () => "received" });
  const openCheckout = (row) => openMove(row, "Check out", CUSTODY.OUT, {
    fields: [{ name: "holder", label: "Give to", type: "select", required: true, options: [{ value: "", label: "Choose agent" }, ...personOptions(data.evidence.agents)] }, entryField("Purpose", { required: true })],
    done: ({ holder }) => `checked out to ${data.evidence.agents.find((person) => person.user_id === holder)?.agent_name}`
  });
  const openRelease = (row) => openMove(row, "Release", CUSTODY.RELEASED, { note: text("depot.evidence.release"), fields: [entryField("Reason", { required: true })], done: () => "released from evidence" });
  const openClose = (row) => openMove(row, "Close", CUSTODY.CLOSED, {
    note: text("depot.evidence.close"),
    fields: [{ name: "outcome", label: "What became of it", type: "select", options: codes().list("evidence_outcome") }, entryField("Who dealt with it and how", { required: true })],
    done: () => "closed"
  });
  const openPhotos = (row) => openChange(row, {
    submitLabel: "Upload photos",
    fields: [{ name: "caption", label: "Caption", maxLength: 200, wide: true }, images.field("Photos", { required: true, multiple: true, profile: "evidence" })],
    run: ({ caption, image: files }) => images.each(files, uploadTo(row.id, caption)),
    done: ({ image: files }, missed) => missed ?? `${plural(files.length, "photo")} added to ${evidenceCode(row)}.`
  });
  const openRemove = (row) => openChange(row, { ...recordRemoval("evidence", row, "record", { text, write: rpc }), fields: [], done: () => `${evidenceCode(row)} removed.` });

  const stepsFor = (row) => [
    ...(canManage() && [CUSTODY.SUBMITTED, CUSTODY.OUT].includes(row.status) ? [["Receive", openReceive]] : []),
    ...(canManage() && row.status === CUSTODY.HELD ? [["Check out", openCheckout]] : []),
    ...(row.can_release ? [["Release", openRelease]] : []),
    ...(canManage() && row.status === CUSTODY.RELEASED ? [["Close", openClose]] : []),
    ...(row.can_edit ? [["Edit", openEdit]] : []),
    ...(row.status !== CUSTODY.CLOSED && (canManage() || row.can_edit) ? [["Add photos", openPhotos]] : []),
    ...(data.control ? [["Remove", openRemove]] : [])
  ];

  function renderRecord(row) {
    detailEl.hidden = !row;
    if (!row) return;
    const item = caseOf(row);
    const status = codes().of("evidence_status", row.status);
    const photos = images.of("evidence", row.id);
    detailEl.replaceChildren(
      recordHead({ icon: "evidence", kicker: `DEPOT // EVIDENCE // ${codes().of("evidence_kind", row.kind).label.toUpperCase()}`, title: titleOf(row), code: evidenceCode(row), mark: status }),
      ...actionBar(stepsFor(row).map(([label, act]) => [label, () => act(row)])),
      documentSheet({
        key: "evidence-record",
        label: "RECORD",
        facts: [
          { term: "Held by", description: personnel.link(row.status === CUSTODY.CLOSED ? null : row.holder, row.holder_name, custodian(row)), tone: handoverLapsed(row) ? "danger" : undefined },
          ...(row.outcome ? [{ term: "Outcome", description: tag(codes().of("evidence_outcome", row.outcome)) }] : []),
          { term: "Quantity", description: formatCount(row.quantity) },
          { term: "Taken from", description: row.target_id && can("watchtower.file") ? linkButton(row.source, `Open target file for ${row.source}`, () => openTarget(row.target_id).catch((error) => section.setStatus(error.message))) : row.source ?? "—" },
          { term: "Taken at", description: getWorldDateTimeLabel(row.seized_at) },
          { term: "Case", description: item ? linkButton(codedTitle(item), `Open ${item.code}`, () => openCase(item.id).catch((error) => section.setStatus(error.message))) : row.case_id ? "Held by COMMISSION" : row.linked ? "On a case you cannot open" : "—" },
          { term: "Submitted by", description: agentLabel(row.filer_name) }
        ],
        main: [
          ...(photos.length ? [blockHeading("PHOTOS"), images.gallery(photos, { label: row.title, onRemove: (image) => images.remove(image).then(context.refresh) })] : []),
          blockHeading("CHAIN OF CUSTODY"),
          timeline(row.notes.map((note) => ({ ...note, title: codes().of("evidence_log", note.kind).label, tone: codes().of("evidence_log", note.kind).tone })).reverse(), "No transfers recorded.")
        ]
      })
    );
  }

  function caseTab(item, loaded, open) {
    const rows = data.evidence.rows.filter((row) => row.case_id === item.id);
    const adds = canAdd() && data.evidence.cases.some((entry) => entry.id === item.id && entry.status !== "CLOSED");
    return { id: "evidence", label: "Evidence", count: rows.length, draw: () => [
      blockHeading("IN CUSTODY", adds && ["Submit evidence", () => openSubmit({ case: item.id })]),
      dataTable(["Item", "Custody", "Taken"], rows.map((row) => {
        const status = codes().of("evidence_status", row.status);
        return compose("tr", "",
          cell(compose("div", "ledger-name", linkButton(titleOf(row), `Open ${evidenceCode(row)}`, () => open(row)), element("small", "", [evidenceCode(row), codes().of("evidence_kind", row.kind).label, row.source && `from ${row.source}`].filter(Boolean).join(" · ")))),
          compose("td", "ledger-fit", tag({ label: status.label, tone: status.tone }), row.holder && element("small", "", custodian(row))),
          cell(getWorldDateLabel(row.seized_at), "ledger-fit"));
      }), { className: "ledger", emptyText: loaded ? "No evidence in custody for this case." : "Loading evidence…" })
    ] };
  }

  keepRecord(rootEl, picker, (id) => {
    section.showAll();
    picker.select(id);
  });
  return {
    ...section,
    caseTab,
    submit: openSubmit
  };
}
