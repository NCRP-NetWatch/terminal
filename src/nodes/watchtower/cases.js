import { classificationField, reclassifyForm } from "../../ui/classification.js";
import { actionBar, blockHeading as heading, button, card, cell, codedPick, compose, countStrip, element, fillRows, gauge, itemVisual, kickerOf, linkButton, listOr, marking, part, readout, sheetHead, tableWrap, tag, timeTag, toned, writeTo } from "../../ui/dom.js";
import { createPicker, focusPressed } from "../../ui/navigation.js";
import { editTabs, historyBlock, notesList } from "../../ui/dialog.js";
import { describe } from "../../ui/tips.js";
import { rail } from "../../ui/rails.js";
import { removalForm, revisionForm, showField } from "../../ui/forms.js";
import { fromWorldDateInput, getWorldDateLabel, getWorldDateTimeLabel, getWorldStampPresentation, toWorldDateInput } from "../../rules/dates.js";
import { NONE, agentLabel, clipText, codedTitle, formatCount, formatEddies, groupByChoice, noneShown, personOptions, plural, recordCode, textMatcher, toOptions } from "../../rules/format.js";
import { CASE_STATUS, EVIDENCE, SITREP, TIP, caseCode, caseSearchFields, entryCode, imagesOf, memoCode, names, prepareCases } from "../../rules/cases.js";
import { createCodeBook, entryField, noteField, provenanceFields, readProvenance, revisionOf } from "../../rules/watchtower.js";
import { documentBlock, documentSheet, prose } from "../../ui/markdown.js";
import { documentField, excerpt } from "../../rules/markdown.js";

const LOADING = "Loading cases…";
const BUCKET = "case-files";
const IMAGE_EDGE = 1600;
const IMAGE_LIMIT = 2097152;
const SIGNED_FOR = 3600;
const SUBJECT_KINDS = [{ value: "target", label: "Target file" }, { value: "group", label: "Gang file" }, { value: "name", label: "Name not on file" }];
const SUBJECT_LISTS = { target: "watchtowerTargetSuggestions", group: "watchtowerGroupSuggestions", name: "" };
const ENTRY_ONLY = ["subject", "reliability", "source", "occurred", "cites", "image"];
const keyOf = (row) => row.code ?? memoCode(row.id);
const ids = (members) => members.map((member) => member.user_id);

async function toWebp(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.convertToBlob({ type: "image/webp", quality: 0.85 });
}

export function createCases({ paperwork, rootEl, dialog, getSupabaseClient, can, clearance, text, getAccess, write, joint = false, linkedMemo, findTargetById = () => null, findGroupById = () => null, openTarget, openGroup }) {
  const searchEl = part(rootEl, "search");
  const addEl = part(rootEl, "add");
  const referEl = button("Refer report", () => openReport());
  if (!joint) addEl.before(referEl);
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const kicker = kickerOf(rootEl);
  const say = writeTo(part(rootEl, "status"));
  const picker = createPicker({ keyOf, onPick: renderDetail });
  let cases = [];
  let tips = [];
  let memos = [];
  let codes = createCodeBook();
  let purchases = [];
  let agents = [];
  let urls = new Map();
  let notice = LOADING;

  const codeOf = (category, code) => codes.of(category, code);
  const options = (category, keep) => codes.list(category, keep);
  const formIn = dialog.formIn(kicker);
  const openForm = (title, heading, block) => formIn(title, { heading, ...block });
  const shared = () => joint ? cases.filter((item) => item.joint) : cases;

  async function upload(item, file) {
    const blob = await toWebp(file).catch(() => { throw new Error("Could not read the image. Choose a PNG, JPEG, or WebP file."); });
    if (blob.size > IMAGE_LIMIT) throw new Error("The image is over 2 MB after conversion. Crop it and try again.");
    const path = `${item.id}/${crypto.randomUUID()}.webp`;
    const { error } = await getSupabaseClient().storage.from(BUCKET).upload(path, blob, { contentType: "image/webp" });
    if (error) throw new Error(`Could not upload the image. ${error.message}`);
    return path;
  }

  function imageLink(path) {
    const url = urls.get(path);
    if (!url) return element("span", "data-label", "Image unavailable.");
    const link = compose("a", "", itemVisual({ image: url }));
    Object.assign(link, { href: url, target: "_blank", rel: "noopener" });
    link.setAttribute("aria-label", "Open image in a new tab");
    return link;
  }

  const memberOptions = (ncpd) => personOptions(agents.filter((agent) => agent.ncpd === ncpd));

  function openReport() {
    openForm("WATCHTOWER", "Refer report or observation", {
      submitLabel: "Send referral",
      note: text("watchtower.cases.refer"),
      fields: [
        { name: "title", label: "Report title", maxLength: 120, required: true, wide: true },
        { name: "grounds", label: "Grounds", type: "checkboxes", options: options("case_ground"), required: true },
        { name: "source", label: "Source and event time", maxLength: 240, required: true, wide: true },
        entryField("What you saw, did and hold as evidence", { required: true, maxLength: 9000 })
      ],
      run: ({ title, grounds, source, text: details }) => write("watchtower_case_refer", {
        p_target: null, p_trace_at: null, p_grounds: grounds, p_text: [title, source, details].join("\n\n")
      }, (id) => picker.select(caseCode(id)))
    });
  }

  const leadField = (item) => {
    const eligible = agents.filter((agent) => agent.watchtower || agent.user_id === item?.lead);
    const value = item?.lead ?? (eligible.some((agent) => agent.user_id === getAccess().userId) ? getAccess().userId : "");
    return { name: "lead", label: "Case lead", type: "select", required: true, value, options: [...(value ? [] : [{ value: "", label: "Choose a WATCHTOWER lead" }]), ...eligible.map((agent) => ({ value: agent.user_id, label: agent.agent_name }))] };
  };

  const caseForm = (item, tip) => ({
    submitLabel: item ? "Save case" : "Open case",
    note: item ? "The case history records each change. Edit the case document from the case file." : tip ? "This case will inherit the tip’s classification and link to the original report." : text("watchtower.cases.open"),
    fields: [
      { name: "title", label: "Title", maxLength: 120, required: true, wide: true, value: item?.title ?? tip?.subject ?? "" },
      { name: "grounds", label: "Grounds", type: "checkboxes", options: options("case_ground", item?.grounds), value: item?.grounds ?? [], required: true },
      leadField(item),
      { name: "due", label: "Deadline", type: "date", value: toWorldDateInput(item?.due_on) },
      { name: "budget", label: "Budget (€$)", type: "number", min: 1, step: 0.01, value: item?.budget ?? "" },
      { name: "team", label: "Case team", type: "checkboxes", options: memberOptions(false), value: ids(item?.agents ?? []) },
      ...(item && can("callbox.manage") ? [{ name: "ncpd", label: "NCPD team", type: "checkboxes", options: memberOptions(true), value: ids(item?.ncpd ?? []) }] : []),
      ...(!item && !tip && can("classify.watchtower") ? [classificationField(getAccess(), "cases")] : []),
      ...(item ? [] : [documentField("summary", "Source report and case document", { required: true, value: tip?.body ?? "" })])
    ],
    run: (values) => write("watchtower_case_save", {
        ...(tip && { p_memo: tip.id }),
        p_id: item?.id ?? null,
        p_title: values.title,
        p_grounds: values.grounds,
        ...(values.classification !== undefined && { p_classification: values.classification }),
        p_summary: item ? null : values.summary,
        p_due: fromWorldDateInput(values.due),
        p_budget: values.budget ? Number(values.budget) : null,
        p_lead: values.lead || null,
        p_team: [...values.team, ...(values.ncpd ?? ids(item?.ncpd ?? []))],
        p_seen: item?.updated_at ?? null
      }, (id) => picker.select(caseCode(id)))
  });

  const openCaseForm = (item, tip) => openForm(item?.code ?? "Open case", item ? "Edit case" : tip ? `Open case from ${memoCode(tip.id)}` : "Open case", caseForm(item, tip));

  const statusChange = (item, status, label, field, extra = []) => openForm(item.code, label, {
    submitLabel: label,
    note: field.note,
    fields: [...extra, entryField(field.label, { required: field.required })],
    run: ({ text: note, into }) => write("watchtower_case_status", { p_id: item.id, p_status: status, p_text: note, p_into: into ? Number(into) : null, p_seen: item.updated_at })
  });

  const linkable = (except) => cases.filter((other) => other !== except && other.status !== CASE_STATUS.CLOSED && other.can_manage);
  const caseOptions = (rows) => toOptions(rows, codedTitle);

  function caseActions(item) {
    const control = can("watchtower.control");
    const opens = can("watchtower.investigate");
    const accept = item.status === CASE_STATUS.REFERRED && opens ? [["Accept", () => statusChange(item, CASE_STATUS.OPEN, "Accept referral", { label: "Next step" })]] : [];
    if (!item.can_manage) return accept;
    return [
      ["Edit case", () => openCaseForm(item)],
      ...accept,
      ...(item.status === CASE_STATUS.REFERRED ? [
        ...(linkable(item).length ? [["Fold into case", () => statusChange(item, CASE_STATUS.CLOSED, "Fold into case", { label: "Note" }, [{ name: "into", label: "Case", type: "select", options: caseOptions(linkable(item)) }])]] : []),
        ["Decline", () => statusChange(item, CASE_STATUS.CLOSED, "Decline referral", { label: "Reason for declining", required: true })]
      ] : []),
      ...(item.status === CASE_STATUS.OPEN ? [["Close case", () => statusChange(item, CASE_STATUS.CLOSED, "Close case", { label: "Closing summary", required: true, note: text("watchtower.cases.close") })]] : []),
      ...(item.status === CASE_STATUS.CLOSED && opens ? [["Reopen", () => statusChange(item, CASE_STATUS.OPEN, "Reopen case", { label: "Reason", required: true })]] : []),
      ...(control ? [["Remove", () => openForm(item.code, "Remove case", removalForm("case", "the Watchtower", () => write("watchtower_case_remove", { p_id: item.id }), "Remove this case from the Watchtower? A copy stays in the database, and linked memos are unlinked."))]] : [])
    ];
  }

  const subjectCall = (item, args) => write("watchtower_case_subject", { p_case: item.id, p_subject: null, p_kind: null, p_name: null, p_involvement: null, p_remove: false, ...args });

  function openAddSubject(item) {
    const kinds = can("watchtower.view") ? SUBJECT_KINDS : SUBJECT_KINDS.filter(({ value }) => value === "name");
    openForm(item.code, "Add subject", {
      submitLabel: "Add subject",
      fields: [
        { name: "kind", label: "Subject", type: "select", options: kinds },
        { name: "name", label: "Name", maxLength: 100, list: SUBJECT_LISTS[kinds[0].value], required: true },
        { name: "involvement", label: "Involvement", type: "select", options: options("involvement") }
      ],
      onChange: ({ kind }, form) => form.elements.name.setAttribute("list", SUBJECT_LISTS[kind]),
      run: ({ kind, name, involvement }) => subjectCall(item, { p_kind: kind, p_name: name, p_involvement: involvement })
    });
  }

  function openSubject(item, subject, file) {
    const edit = dialog.form({ submitLabel: "Save involvement", fields: [{ name: "involvement", label: "Involvement", type: "select", value: subject.involvement, options: options("involvement", subject.involvement) }], run: ({ involvement }) => subjectCall(item, { p_subject: subject.id, p_involvement: involvement }) });
    const remove = dialog.form(removalForm("subject", item.code, () => subjectCall(item, { p_subject: subject.id, p_remove: true }), `Take ${subject.name} off ${item.code}? The case log keeps the record.`));
    dialog.open({
      kicker,
      title: subject.name,
      blocks: [
        file && { type: "actions", actions: [[file.label, file.open]] },
        { type: "notes", heading: `Entries on ${item.code}`, emptyText: "No entries name this subject.", notes: item.entries.filter((note) => Number(note.details.subject) === subject.id).map((note) => logEntry(item, note)) },
        ...(item.can_log ? [editTabs("case-subject", item.code, edit, remove)] : [])
      ]
    });
  }

  function subjectCard(item, subject) {
    const target = subject.target_id && findTargetById(subject.target_id);
    const group = subject.group_id && findGroupById(subject.group_id);
    const file = target ? { label: "Open target file", open: () => openTarget(target) } : group ? { label: "Open gang file", open: () => openGroup(group) } : null;
    const description = subject.target_id ? [subject.status, subject.affiliation].filter(Boolean).join(" · ") || "Target file" : subject.group_id ? ["Gang file", subject.threat && `Street threat: ${subject.threat.label}`].filter(Boolean).join(" · ") : "Not on file";
    return toned(card({ label: subject.involvementOf.label, title: subject.name, description, action: "Entries", onClick: () => openSubject(item, subject, file) }), subject.involvementOf.tone);
  }

  const objectiveCall = (item, args) => write("watchtower_case_objective", { p_case: item.id, p_id: null, p_text: null, p_due: null, p_done: null, p_remove: false, ...args });
  const objectiveFields = (objective) => [
    { name: "text", label: "Objective", maxLength: 200, required: true, wide: true, value: objective?.text ?? "" },
    { name: "due", label: "Due", type: "date", value: toWorldDateInput(objective?.dueOn) }
  ];

  function openObjective(item, objective) {
    const edit = { submitLabel: objective ? "Save objective" : "Add objective", fields: objectiveFields(objective), run: ({ text: body, due }) => objectiveCall(item, { p_id: objective?.id ?? null, p_text: body, p_due: fromWorldDateInput(due) }) };
    if (!objective) return openForm(item.code, "Add objective", edit);
    const remove = dialog.form(removalForm("objective", item.code, () => objectiveCall(item, { p_id: objective.id, p_remove: true }), "Take this objective off the case? The case log keeps the record."));
    dialog.open({ kicker, title: item.code, blocks: [editTabs("case-objective", "Objective", dialog.form(edit), remove)] });
  }

  function objectiveRow(item, objective) {
    const input = Object.assign(element("input"), { id: `objective-${objective.id}`, type: "checkbox", checked: objective.done, disabled: !item.can_log });
    input.addEventListener("change", () => objectiveCall(item, { p_id: objective.id, p_done: input.checked }).then((result) => result && say(result), (error) => {
      input.checked = !input.checked;
      say(`Could not save the objective. ${error.message || "Try again."}`);
    }));
    const due = [objective.dueOn && `Due ${getWorldDateLabel(objective.dueOn)}`, objective.done && objective.doneBy && `Done by ${objective.doneBy}`].filter(Boolean).join(" · ");
    const label = compose("label", "", input, ` ${objective.text}`, toned(element("small", "data-label", objective.overdue ? `Overdue · ${due}` : due), objective.overdue ? "danger" : undefined));
    return compose("div", "objective", label, item.can_manage && button("Edit", () => openObjective(item, objective)));
  }

  function openEntry(item, kind) {
    const cited = item.entries.filter((note) => note.kind !== SITREP).toReversed();
    openForm(item.code, kind === SITREP ? "Update situation" : "Log entry", {
      submitLabel: "Add entry",
      note: text(`${joint ? "callbox" : "watchtower"}.cases.${kind === SITREP ? "sitrep" : "entry"}`),
      fields: [
        { name: "kind", label: "Entry type", type: "select", value: kind, options: options("case_entry") },
        { name: "subject", label: "Subject", type: "select", options: [NONE, ...toOptions(item.subjects, (subject) => subject.name)] },
        ...provenanceFields(codes),
        { name: "seized", label: "Item seized", maxLength: 120 },
        { name: "quantity", label: "Quantity", type: "number", min: 1, max: 9999, step: 1, value: "1" },
        entryField("Entry", { required: true }),
        ...(cited.length ? [{ name: "cites", label: "Based on entries", type: "checkboxes", options: cited.map((note) => ({ value: note.id, label: `${note.title}: ${excerpt(note.text, 60)}` })) }] : []),
        { name: "image", label: "Image", type: "file", accept: "image/png, image/jpeg, image/webp", wide: true }
      ],
      onChange: ({ kind: chosen }, form) => {
        for (const name of ["seized", "quantity"]) showField(form, name, chosen === EVIDENCE);
        for (const name of ENTRY_ONLY) if (form.querySelector(`[name="${name}"]`)) showField(form, name, chosen !== SITREP);
      },
      run: async ({ kind: chosen, subject, seized, quantity, text: body, image, cites = [], ...values }) => {
        const entry = chosen !== SITREP;
        return write("watchtower_case_entry", {
          p_case: item.id,
          p_kind: chosen,
          p_text: body,
          p_subject: entry && subject ? Number(subject) : null,
          p_item: seized || null,
          p_quantity: quantity ? Number(quantity) : null,
          p_image: entry && image ? await upload(item, image) : null,
          p_details: entry ? { ...readProvenance(values), cites } : null
        });
      }
    });
  }


  const openDocument = (item) => openForm(item.code, "Case document", revisionForm({
    submitLabel: "Save document",
    note: text("watchtower.cases.document"),
    field: documentField("text", "Case document", { required: true }),
    base: item.summary,
    save: (body, base) => write("watchtower_case_document", { p_id: item.id, p_text: body, p_base: base })
  }));

  function openAssess(item, note) {
    dialog.open({
      kicker,
      title: item.code,
      blocks: [
        { type: "notes", notes: [{ ...note, visual: note.details.image && imageLink(note.details.image) }] },
        dialog.form({
          heading: `Reassess ${entryCode(note.no)}`,
          submitLabel: "Save assessment",
          note: "The case history keeps the earlier assessment and your reason.",
          fields: [{ name: "reliability", label: "Reliability", type: "select", value: note.details.reliability, options: options("reliability", note.details.reliability) }, noteField("Reason", { required: true })],
          run: ({ reliability, text: reason }) => write("watchtower_case_assess", { p_case: item.id, p_entry: note.id, p_reliability: reliability, p_text: reason })
        })
      ]
    });
  }

  const logEntry = (item, note) => ({
    ...note,
    visual: note.details.image && imageLink(note.details.image),
    ...(item.can_log && note.no && note.kind !== SITREP ? { onOpen: () => openAssess(item, note), openLabel: `Reassess ${entryCode(note.no)}` } : {})
  });

  function linkDialog(item, title, id, link, unlink) {
    const tabs = [{ id: "link", label: "Link", block: dialog.form(link) }, ...(unlink ? [{ id: "unlink", label: "Unlink", block: dialog.form(unlink) }] : [])];
    dialog.open({ kicker, title: item.code, blocks: [{ type: "tabs", id, heading: title, tabs }] });
  }

  function openPurchase(item) {
    const linked = item.purchases.map(({ purchase_id: id, memo }) => ({ value: id, label: `${id} · ${clipText(memo ?? "", 60)}` }));
    const open = purchases.filter(({ purchase_id: id }) => !item.purchases.some((row) => row.purchase_id === id)).map(({ purchase_id: id, division, memo }) => ({ value: id, label: `${id} · ${division} · ${clipText(memo ?? "", 60)}` }));
    linkDialog(item, "Budget", "case-budget",
      { submitLabel: "Link purchase", note: "Link a purchase on the budget ledger so its held and spent funds count toward this case.", fields: [{ name: "id", label: "Purchase ID", type: "select", options: open, wide: true }], run: ({ id }) => write("watchtower_case_purchase", { p_case: item.id, p_purchase_id: id, p_remove: false }) },
      linked.length && { submitLabel: "Unlink purchase", fields: [{ name: "id", label: "Purchase ID", type: "select", options: linked, wide: true }], run: ({ id }) => write("watchtower_case_purchase", { p_case: item.id, p_purchase_id: id, p_remove: true }) });
  }

  const memoOptions = (rows) => toOptions(rows, (memo) => `${memoCode(memo.id)} · ${codeOf("memo_kind", memo.kind).label} · ${clipText(memo.subject, 60)}`);

  function openMemo(item) {
    linkDialog(item, "Callbox", "case-memo",
      { submitLabel: "Link memo", note: "Linking an NCPD tip that is awaiting review marks it acknowledged.", fields: [{ name: "id", label: "Memo or tip", type: "select", options: memoOptions(memos.filter((memo) => !memo.case_id)), wide: true }], run: ({ id }) => write("watchtower_case_memo", { p_case: item.id, p_memo: Number(id), p_remove: false }) },
      item.memos.length && { submitLabel: "Unlink memo", fields: [{ name: "id", label: "Memo or tip", type: "select", options: memoOptions(item.memos), wide: true }], run: ({ id }) => write("watchtower_case_memo", { p_case: item.id, p_memo: Number(id), p_remove: true }) });
  }

  function ledgerTable(labels, rows, emptyText) {
    const body = element("tbody");
    const wrap = tableWrap(labels, body);
    wrap.querySelector("table").classList.add("ledger");
    fillRows(body, rows, emptyText);
    return wrap;
  }

  function caseLogTable(item) {
    const rows = item.entries.map((entry) => {
      const note = logEntry(item, entry);
      const date = getWorldStampPresentation(note.addedAt);
      const title = element("strong", "note-title", note.onOpen ? linkButton(note.title, note.openLabel, note.onOpen) : note.title);
      return toned(compose("tr", "",
        compose("td", "ledger-name", title),
        compose("td", "", note.addedAt && timeTag(date?.label ?? note.addedAt, date?.iso ?? note.addedAt), note.author && element("span", "note-meta", note.author)),
        compose("td", "case-log-entry", prose(note.text, "note-text"), note.visual, note.meta && element("span", "note-meta", note.meta))
      ), note.tone);
    });
    const wrap = ledgerTable(["Entry", "Logged at / by", "Details"], rows, "No entries recorded.");
    wrap.classList.add("case-log");
    return wrap;
  }

  function reviewerBlock(item) {
    const own = item.reviewers.find(({ id }) => id === getAccess().userId);
    const markRead = button(own?.current ? "Read acknowledged" : own ? "Review again" : "Mark as read", async () => {
      markRead.disabled = true;
      say("");
      try {
        const notice = await write("watchtower_case_review", { p_id: item.id, p_seen: item.updated_at });
        say(notice ?? "Case review recorded.");
      } catch (error) {
        say(error.message ?? "Could not record case review.");
        markRead.disabled = false;
      }
    });
    markRead.disabled = Boolean(own?.current);
    const rows = item.reviewers.map((reviewer) => {
      const date = getWorldStampPresentation(reviewer.addedAt);
      return compose("tr", "", cell(reviewer.author || "Unknown agent"), compose("td", "", timeTag(date?.label ?? reviewer.addedAt, date?.iso ?? reviewer.addedAt), !reviewer.current && element("small", "", "Earlier version")));
    });
    return [heading(`CASE REVIEWERS (${formatCount(item.reviewers.length)})`), markRead, ledgerTable(["Reviewer", "Reviewed at"], rows, "No reviews acknowledged.")];
  }

  const evidenceTable = (item) => ledgerTable(["Item", "Qty", "Logged"], item.evidence.map((note) => compose("tr", "",
      cell(compose("span", "ledger-item", note.details.image && urls.has(note.details.image) && itemVisual({ image: urls.get(note.details.image) }), compose("span", "ledger-name", describe(element("strong", "", [entryCode(note.no), note.details.item].filter(Boolean).join(" ")), note.text), element("small", "", note.meta)))),
      cell(formatCount(note.details.quantity ?? 1), "ledger-count"),
      compose("td", "ledger-fit", getWorldDateLabel(note.addedAt), element("small", "", note.author)))), "No evidence logged.");

  const purchaseTable = (item) => ledgerTable(["Purchase ID", "Reason", "Held", "Spent"], item.purchases.map((row) => compose("tr", "", cell(row.purchase_id, "ledger-fit"), cell(compose("span", "", row.memo ?? "—", element("small", "", [row.division, row.object_code].filter(Boolean).join(" · ")))), cell(formatEddies(row.held), "ledger-end"), cell(formatEddies(row.spent), "ledger-end"))), "No purchases linked.");

  function budgetBlock(item) {
    if (!can("watchtower.note")) return [];
    const committed = item.spent + item.held;
    const budget = Number(item.budget) || 0;
    return [
      heading("BUDGET", item.can_manage && can("watchtower.investigate") && ["Link", () => openPurchase(item)]),
      readout([
        { term: "Budget", description: budget ? formatEddies(budget) : "None set" },
        { term: "Spent", description: formatEddies(item.spent) },
        { term: "Held", description: formatEddies(item.held) },
        ...(budget ? [{ term: "Remaining", description: formatEddies(budget - committed) }] : [])
      ]),
      ...(budget ? [gauge(committed, budget)] : []),
      listOr(item.purchases, () => purchaseTable(item), "No purchases linked.")
    ];
  }

  const memoEntry = (memo) => ({ onOpen: linkedMemo?.(memo.id), openLabel: "Open " + memoCode(memo.id), title: `${memoCode(memo.id)} · ${memo.subject}`, addedAt: memo.created_at, text: excerpt(memo.body, 280), author: agentLabel(memo.filer_name), meta: [codeOf("memo_kind", memo.kind).label, codeOf("memo_status", memo.status).label].join(" · "), tone: codeOf("memo_kind", memo.kind).tone });

  function originEntry({ origin }) {
    const record = findTargetById(origin.target_id);
    const link = record ? { onOpen: () => openTarget(record), openLabel: `Open target file for ${origin.name}` } : {};
    return origin.note ? { ...origin.note, title: `Trace on ${origin.name}`, ...link } : { title: origin.name, text: "Referred from this target file.", ...link };
  }

  function releasedMember({ agent_name, release }) {
    const status = !release ? "No release in effect" : release.id ? [recordCode("REG", release.id), release.ends_at && `until ${getWorldDateTimeLabel(release.ends_at)}`].filter(Boolean).join(" · ") : "Release in effect";
    return compose("span", "ledger-name", agentLabel(agent_name), release !== undefined && element("small", "", status));
  }

  const memberNames = (members) => members.map((member) => member.agent_name).join(", ");

  function renderCase(item) {
    detailEl.replaceChildren(
      sheetHead(item.code, item.title, compose("div", "tag-list", tag({ label: item.statusOf.label, tone: item.statusOf.tone }), marking(getAccess().classification(item.classification) ?? clearance(item.joint ? "callbox.view" : "watchtower.note")))),
      ...actionBar([...caseActions(item), ...(item.can_classify ? [["Reclassify", () => openForm(item.code, "Classification", reclassifyForm(getAccess(), "cases", item, (args) => write("reclassify", args)))]] : [])]),
      paperwork.contextBar("case", item.id, item.code + " · " + item.title, { readOnly: !item.can_log, parentMark: item.classification }),
      documentSheet(
        rail("case-file", "case file", "stack case-rail",
          heading("CASE FILE"),
          readout([
            { term: "Lead", description: item.lead_name ?? "Unassigned" },
            { term: "Deadline", description: item.due_on ? compose("span", "", getWorldDateLabel(item.due_on), item.overdue && element("small", "", "Overdue")) : "None", tone: item.overdue ? "danger" : undefined },
            { term: "Grounds", description: compose("span", "", ...item.grounds.map((ground) => element("small", "", codeOf("case_ground", ground).label))) },
            { term: item.status === CASE_STATUS.REFERRED ? "Referred by" : "Filed by", description: compose("span", "", agentLabel(item.filer_name), element("small", "", getWorldDateLabel(item.created_at))) },
            ...(item.closed_at ? [{ term: "Closed", description: getWorldDateLabel(item.closed_at) }] : []),
            { term: "Team", description: memberNames(item.agents) || "—" },
            { term: "NCPD team", description: item.ncpd.length ? compose("span", "", ...item.ncpd.map(releasedMember)) : "Not shared" },
            { term: "Last activity", description: getWorldDateLabel(item.updated_at) }
          ], "readout readout-stack"),
          heading(`SUBJECTS (${formatCount(item.subjects.length)})`, item.can_log && ["Add", () => openAddSubject(item)]),
          listOr(item.subjects, (rows) => compose("div", "card-grid", ...rows.map((subject) => subjectCard(item, subject))), "No subjects named."),
          heading(`OBJECTIVES (${item.done}/${item.objectives.length})`, item.can_manage && ["Add", () => openObjective(item)]),
          listOr(item.objectives, (rows) => compose("div", "field-checks objective-list", ...rows.map((objective) => objectiveRow(item, objective))), "No objectives recorded."),
          ...budgetBlock(item),
          heading("CALLBOX", item.can_manage && ["Link", () => openMemo(item)]),
          notesList(item.memos.map(memoEntry), "No memos or tips linked."),
          ...(item.origin ? [heading("ORIGIN"), notesList([originEntry(item)], "")] : [])
        ),
        [
          documentBlock({ label: "CASE DOCUMENT", title: `${item.code} case document`, text: item.summary, empty: "No case document recorded.", stamp: revisionOf(item.history), actions: [item.can_document && ["Edit document", () => openDocument(item)]] }),
          heading(`CASE LOG (${formatCount(item.entries.length)})`, item.can_log && ["Log entry", () => openEntry(item)]),
          caseLogTable(item)
        ],
        [
          ...(item.conclusion ? [heading("CONCLUSION"), notesList([{ ...item.conclusion, tone: "case" }], "")] : []),
          heading("CURRENT SITUATION", item.can_log && ["Update", () => openEntry(item, SITREP)]),
          item.situation ? notesList([logEntry(item, item.situation)], "") : element("p", "form-note", "No situation report yet. Say where the case stands so the next agent can pick it up."),
          ...(item.evidence.length ? [heading("EVIDENCE LOCKER"), evidenceTable(item)] : []),
          ...reviewerBlock(item),
          historyBlock("CASE HISTORY", item.history)
        ]
      )
    );
  }

  function renderTip(memo) {
    detailEl.replaceChildren(
      sheetHead(`${memoCode(memo.id)} // ${codeOf("memo_kind", memo.kind).label}`, memo.subject, compose("div", "tag-list", tag(codeOf("memo_status", memo.status)), marking(getAccess().classification(memo.classification)))),
      ...actionBar([...(can("watchtower.investigate") ? [["Open case", () => openCaseForm(null, memo)]] : []), ...(linkable().length ? [["Link to case", () => openLinkTip(memo)]] : [])]),
      documentSheet(
        rail("case-file", "tip details", "stack case-rail", heading("TIP"), readout([{ term: "From", description: agentLabel(memo.filer_name) }, { term: "Filed", description: getWorldDateLabel(memo.created_at) }], "readout readout-stack")),
        [documentBlock({ label: "REPORT", title: memo.subject, text: memo.body })]
      )
    );
  }

  function openLinkTip(memo) {
    openForm(memoCode(memo.id), "Link to case", {
      submitLabel: "Link tip",
      note: "Linking a tip that is awaiting review marks it acknowledged.",
      fields: [{ name: "case", label: "Case", type: "select", options: caseOptions(linkable()), wide: true }],
      run: ({ case: id }) => write("watchtower_case_memo", { p_case: Number(id), p_memo: memo.id, p_remove: false }, () => picker.select(caseCode(id)))
    });
  }

  function renderDetail(row) {
    detailEl.hidden = !row;
    if (row) (row.code ? renderCase : renderTip)(row);
    else detailEl.replaceChildren();
  }

  const caseEntry = (item) => codedPick({
    title: item.title,
    detail: [item.status === CASE_STATUS.REFERRED ? `Referred by ${agentLabel(item.filer_name)}` : `${item.lead_name ?? "Unassigned"} · ${plural(item.subjects.length, "subject")}`, item.lapse].filter(Boolean).join(" · "),
    code: item.code,
    tone: item.overdue ? "danger" : item.lapse ? "warning" : item.statusOf.tone
  });
  const tipEntry = (memo) => codedPick({ title: memo.subject, detail: `${agentLabel(memo.filer_name)} · ${getWorldDateLabel(memo.created_at)}`, code: memoCode(memo.id), tone: codeOf("memo_kind", memo.kind).tone });

  function render() {
    const opens = can("watchtower.investigate");
    const listTips = opens && !joint;
    part(rootEl, "intro").textContent = text(joint ? "callbox.cases" : can("watchtower.lead") ? "watchtower.cases.manage" : "watchtower.cases");
    referEl.hidden = joint || !can("watchtower.refer");
    addEl.hidden = !opens || joint;
    const matches = textMatcher(searchEl.value);
    const rows = shared();
    const shown = rows.filter((item) => matches(caseSearchFields(item)));
    const shownTips = listTips ? tips.filter((memo) => matches([memoCode(memo.id), memo.subject, memo.body, memo.filer_name])) : [];
    const statuses = options("case_status");
    countStrip([...statuses.map(({ value, label }) => [label, rows.filter((item) => item.status === value).length]), ...(listTips ? [["NCPD tips", tips.length]] : [])], part(rootEl, "stats"));
    picker.drawList(listEl, {
      groups: groupByChoice([...statuses, { value: TIP, label: "NCPD tips" }], [...shown, ...shownTips], (row) => row.code ? row.status : TIP),
      entry: (row) => row.code ? caseEntry(row) : tipEntry(row),
      emptyText: noneShown("cases", rows.length, notice)
    });
  }

  async function sign(paths) {
    if (!paths.length) return new Map();
    const { data } = await getSupabaseClient().storage.from(BUCKET).createSignedUrls(paths, SIGNED_FOR);
    return new Map((data ?? []).filter(({ signedUrl }) => signedUrl).map(({ path, signedUrl }) => [path, signedUrl]));
  }

  function reveal(id) {
    searchEl.value = "";
    say("");
    picker.select(caseCode(id));
  }

  for (const [control, event, handler] of [[searchEl, "input", render], [addEl, "click", () => openCaseForm()]]) control.addEventListener(event, handler);

  return {
    render,
    reveal,
    focus: () => focusPressed(listEl),
    all: () => cases,
    awaiting: () => cases.filter(({ status }) => status === CASE_STATUS.REFERRED).length,
    forTarget: (id) => cases.filter((item) => names(item, { targetIds: [id] })),
    forGroup: (group) => cases.filter((item) => names(item, { targetIds: group.members.map(({ record }) => record.id), groupId: group.id })),
    async setData(data) {
      codes = createCodeBook(data?.codes ?? []);
      cases = prepareCases(data?.cases ?? [], codes);
      memos = data?.memos ?? [];
      tips = memos.filter((memo) => memo.kind === TIP && !memo.case_id);
      purchases = data?.purchases ?? [];
      agents = data?.agents ?? [];
      notice = "";
      const current = cases;
      urls = new Map();
      const signed = await sign([...new Set(imagesOf(shared()))]).catch(() => new Map());
      if (current !== cases) return;
      urls = signed;
      render();
    },
    reset() {
      cases = [];
      tips = [];
      memos = [];
      agents = [];
      purchases = [];
      codes = createCodeBook();
      urls = new Map();
      notice = LOADING;
      searchEl.value = "";
      say("");
      render();
    }
  };
}
