import { classificationField, isProtected, markTag, protectedField, readMark, recordMark } from "./classification.js";
import { actionBar, blockHeading as heading, button, card, cell, codedPick, compose, countStrip, dataTable, element, gauge, kickerOf, linkButton, listOr, part, readout, recordHead, tag, timeTag, toned, writeTo } from "./dom.js";
import { createPicker, keepRecord } from "./navigation.js";
import { editTabs, historyBlock, notesList } from "./dialog.js";
import { createChecklist } from "./checklist.js";
import { fileTabs } from "./dossier.js";
import { agentNode, caseNode, dayTicks, factsOf, groupNode, instantOf, nowIn, projected, targetNode } from "./projected.js";
import { openLinks } from "./links.js";
import { describe } from "./tips.js";
import { transferredEntry, transferredSheet } from "./transferred.js";
import { recordRemoval, removalForm, revisionForm, showField } from "./forms.js";
import { handover, lapsed } from "./responsibility.js";
import { fromWorldDateInput, getRelativeLabel, getWorldDateLabel, getWorldDateTimeLabel, getWorldStampPresentation, toWorldDateInput } from "../rules/dates.js";
import { NONE, agentLabel, clipText, codedTitle, formatCount, formatEddies, groupByChoice, noneShown, personOptions, plural, recordCode, sumOf, textMatcher, toOptions } from "../rules/format.js";
import { CASE_HOLDERS, CASE_STATUS, EVIDENCE, SITREP, TIP, TRANSFERRED, caseSearchFields, entryCode, holderLabel, memoCode, outsideCommission, prepareCases, prepareMoved } from "../rules/cases.js";
import { protectedEntry } from "../rules/classification.js";
import { affiliationLink, involvementLink } from "../rules/intel.js";
import { createCodeBook, entryField, noteField, provenanceFields, readProvenance, revisionOf } from "../rules/watchtower.js";
import { documentBlock, documentSheet, prose } from "./markdown.js";
import { documentField, excerpt } from "../rules/markdown.js";

const LOADING = "Loading cases…";
const SUBJECT_KINDS = [{ value: "target", label: "Target file" }, { value: "group", label: "Organization" }, { value: "name", label: "Name not on file" }];
const SUBJECT_LISTS = { target: "watchtowerTargetSuggestions", group: "watchtowerGroupSuggestions", name: "" };
const ACCESS_AFTER = [{ value: "keep", label: "The new NODE, and everyone who reads the case now" }, { value: "", label: "The new NODE only" }];
const ASSIGNED = "ASSIGNED";
const INBOX = "INBOX";
const ENTRY_ONLY = ["subject", "concerned", "reliability", "source", "occurred", "disciplines", "cites", "image", "restricted"];
const isPast = (due) => due?.length > 10 && Date.parse(due) < Date.now();
const ids = (members) => members.map((member) => member.user_id);

export function createCases({ paperwork, rootEl, dialog, images, can, sees, text, getAccess, write, node = "watchtower", joint = false, office, linkedMemo, findTargetById = () => null, findGroupById = () => null, openTarget, openGroup, openCase, openRecord, related = () => [], connected = () => [], toneOf = () => undefined, personnel }) {
  const searchEl = part(rootEl, "search");
  const addEl = part(rootEl, "add");
  const triages = node === "watchtower" && !joint;
  const referEl = office ? button("File a report", () => office.file()) : button("Refer report", () => openReport());
  referEl.dataset.part = "refer";
  if (!joint) addEl.before(referEl);
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const kicker = kickerOf(rootEl);
  const say = writeTo(part(rootEl, "status"));
  const nameOf = (row) => row.code ?? inbox.codeOf(row);
  const picker = createPicker({ keyOf: (row) => row.code ? row.id : nameOf(row), nameOf, onPick: renderDetail });
  let cases = [];
  let moved = [];
  let tips = [];
  let memos = [];
  let codes = createCodeBook();
  let purchases = [];
  let agents = [];
  let notice = LOADING;
  const views = new Map();

  const codeOf = (category, code) => codes.of(category, code);
  const options = (category, keep) => codes.list(category, keep);
  const formIn = dialog.formIn(kicker);
  const openForm = (title, heading, block) => formIn(title, { heading, ...block });
  const opens = () => !joint && can(CASE_HOLDERS[node]);
  const reachable = () => joint ? cases.filter((item) => item.joint) : triages ? outsideCommission(cases, sees) : cases;
  const listed = () => joint || triages ? reachable() : cases.filter((item) => item.node === node);
  const notices = () => moved.filter(({ id }) => !listed().some((item) => item.id === id));

  const objectives = createChecklist({
    dialog, kicker, noun: "objective", label: "Objective", maxLength: 200,
    save: ({ id = null, text: body = null, due = null, done = null, remove = false }, item) => write("case_objective", { p_case: item.id, p_id: id, p_text: body, p_due: due, p_done: done, p_remove: remove })
  });

  const imageLink = (id) => images.frame(images.byId(id), { label: "entry image" });

  const memberOptions = (ncpd) => personOptions(agents.filter((agent) => agent.ncpd === ncpd));

  function openReport() {
    openForm("WATCHTOWER", "Refer report or observation", {
      submitLabel: "Send referral",
      note: text("watchtower.cases.refer"),
      fields: [
        { name: "title", label: "Report title", maxLength: 120, required: true, wide: true },
        { name: "grounds", label: "Grounds", type: "checkboxes", options: options("case_ground"), required: true },
        { name: "source", label: "Source and event time", maxLength: 240, required: true, wide: true },
        entryField("What you saw, did, and hold as evidence", { required: true, maxLength: 9000 })
      ],
      run: ({ title, grounds, source, text: details }) => write("case_refer", {
        p_target: null, p_trace_at: null, p_grounds: grounds, p_text: [title, source, details].join("\n\n")
      }, (id) => picker.select(id))
    });
  }

  const leadField = () => {
    const eligible = agents.filter((agent) => agent.watchtower);
    const value = eligible.some((agent) => agent.user_id === getAccess().userId) ? getAccess().userId : "";
    return { name: "lead", label: "Case lead", type: "select", required: true, value, options: [...(value ? [] : [{ value: "", label: "Choose a WATCHTOWER lead" }]), ...eligible.map((agent) => ({ value: agent.user_id, label: agent.agent_name }))] };
  };

  const caseForm = (item, source, holder = item?.node ?? node) => ({
    submitLabel: item ? "Save case" : "Open case",
    note: item ? "Every change is entered in the case history. The case document is edited from the case file." : source.note ?? text(`${holder}.cases.open`),
    fields: [
      { name: "title", label: "Title", maxLength: 120, required: true, wide: true, value: item?.title ?? source.title ?? "" },
      ...(item ? [] : office?.fields(source) ?? []),
      { name: "grounds", label: "Grounds", type: "checkboxes", options: options("case_ground", item?.grounds), value: item?.grounds ?? [], required: holder === "watchtower" },
      ...(holder === "watchtower" && !item?.lead ? [leadField()] : []),
      { name: "due", label: "Deadline", type: "date", value: toWorldDateInput(item?.due_on) },
      { name: "budget", label: "Budget (€$)", type: "number", min: 1, step: 0.01, value: item?.budget ?? "" },
      ...(item?.concerned.length || source?.report ? [] : [{ name: "team", label: "Case team", type: "checkboxes", options: memberOptions(false), value: ids(item?.agents ?? []) }]),
      ...(item && !item.concerned.length && can("ncpd.manage") ? [{ name: "ncpd", label: "NCPD team", type: "checkboxes", options: memberOptions(true), value: ids(item?.ncpd ?? []) }] : []),
      ...(!item && !source.args && can(`classify.${holder}`) ? [classificationField("cases", { owner: holder })] : []),
      ...(item ? [] : [documentField("summary", "Source report and case document", { required: true, value: source.body ?? "" })])
    ],
    onChange: ({ concerned, team }, form) => { if (concerned && team) showField(form, "team", !concerned.length); },
    run: (values) => write("case_save", {
        ...(!item && { p_node: holder, ...source.args, ...office?.args(values) }),
        p_id: item?.id ?? null,
        p_title: values.title,
        p_grounds: values.grounds,
        p_classification: readMark(values.classification) ?? null,
        p_summary: item ? null : values.summary,
        p_due: fromWorldDateInput(values.due),
        p_budget: values.budget ? Number(values.budget) : null,
        p_lead: values.lead || item?.lead || null,
        p_team: [...(values.team ?? []), ...(values.ncpd ?? ids(item?.ncpd ?? []))],
        p_seen: item?.updated_at ?? null
      }, (id) => picker.select(id))
  });

  const openCaseForm = (item, source = {}) => openForm(item?.code ?? "Open case", item ? "Edit case" : source.heading ?? "Open case", caseForm(item, source));

  const statusChange = (item, status, label, field, extra = []) => openForm(item.code, label, {
    submitLabel: label,
    note: field.note,
    fields: [...extra, entryField(field.label, { required: field.required })],
    run: ({ text: note, into }) => write("case_status", { p_id: item.id, p_status: status, p_text: note, p_into: into ? Number(into) : null, p_seen: item.updated_at })
  });

  const closeAction = (item) => item.may.includes("close") ? [["Close case", () => statusChange(item, CASE_STATUS.CLOSED, "Close case", { label: "Closing summary", required: true, note: text(`${item.node}.cases.close`) })]] : [];

  const linkable = (except) => cases.filter((other) => other !== except && other.status !== CASE_STATUS.CLOSED && other.can_manage);
  const holdable = () => linkable().filter((other) => other.node === node);
  const caseOptions = (rows) => toOptions(rows, codedTitle);

  function openTransfer(item) {
    const targets = Object.keys(CASE_HOLDERS).filter((id) => id !== item.node);
    openForm(item.code, "Transfer case", {
      submitLabel: "Transfer case",
      note: text(`${item.node}.cases.transfer`),
      fields: [
        { name: "holder", label: "Transfer to", type: "select", options: targets.map((id) => ({ value: id, label: id.toUpperCase() })) },
        ...(targets.includes("commission") ? [] : [{ name: "keep", label: "Access after the transfer", type: "select", value: "keep", options: ACCESS_AFTER }]),
        entryField("Reason and open work", { required: true }),
        ...(targets.includes("commission") ? [{ name: "concerned", label: "Agents whose conduct the case concerns", type: "checkboxes", options: personOptions(agents.filter((agent) => !agent.ncpd && agent.user_id !== getAccess().userId)) }] : [])
      ],
      run: ({ holder, keep, concerned = [], text: reason }) => write("case_transfer", { p_id: item.id, p_node: holder, p_reason: reason, p_keep: Boolean(keep), p_agents: concerned, p_seen: item.updated_at }, () => picker.select(item.id))
    });
  }

  const responsibility = (item) => ({ type: "cases", id: item.id, seen: item.updated_at, title: codedTitle(item), holder: item.lead, userId: getAccess().userId, options: personOptions(agents.filter((agent) => agent.watchtower)) });

  function openFold(item, targets) {
    const open = item.status === CASE_STATUS.OPEN;
    statusChange(item, CASE_STATUS.CLOSED, "Fold into case", open ? { label: "Reason", required: true, note: text("watchtower.cases.fold") } : { label: "Note" }, [{ name: "into", label: "Case", type: "select", options: caseOptions(targets) }]);
  }

  function caseActions(item) {
    const may = (act) => item.may.includes(act);
    const targets = linkable(item).filter((other) => other.node === item.node);
    return [
      ...(may("accept") ? [["Accept", () => statusChange(item, CASE_STATUS.OPEN, "Accept referral", { label: "Next step" })]] : []),
      ...(item.can_manage ? [["Edit case", () => openCaseForm(item)]] : []),
      ...(!office && may("assign") ? [["Change lead", () => openForm(item.code, "Change lead", handover(responsibility(item), { text, write }))]] : []),
      ...(may("fold") && targets.length ? [["Fold into case", () => openFold(item, targets)]] : []),
      ...(may("decline") ? [["Decline", () => statusChange(item, CASE_STATUS.CLOSED, "Decline referral", { label: "Reason for declining", required: true })]] : []),
      ...(may("transfer") ? [["Transfer", () => openTransfer(item)]] : []),
      ...(office?.actions(item) ?? []),
      ...(item.steps[0]?.stage === "CLOSE" ? [] : closeAction(item)),
      ...(may("reopen") ? [["Reopen", () => statusChange(item, CASE_STATUS.OPEN, "Reopen case", { label: "Reason", required: true })]] : []),
      ...(may("remove") ? [["Remove", () => openForm(item.code, "Remove case", recordRemoval("case", item, "case", { text, write }))]] : [])
    ];
  }

  const subjectArgs = (item, args) => ({ p_case: item.id, p_subject: null, p_kind: null, p_name: null, p_involvement: null, p_remove: false, ...args });
  const subjectCall = (item, args) => write("case_subject", subjectArgs(item, args));

  function openAddSubjects(item) {
    const kinds = can("watchtower.view") ? SUBJECT_KINDS : SUBJECT_KINDS.filter(({ value }) => value === "name");
    openForm(item.code, "Add subjects", {
      submitLabel: "Add subjects",
      fields: [{
        name: "subjects", label: "Subjects", type: "rows", addLabel: "Add another", required: true,
        columns: [
          { name: "kind", label: "Subject", type: "select", options: kinds },
          { name: "name", label: "Name", maxLength: 100, list: SUBJECT_LISTS[kinds[0].value], required: true },
          { name: "involvement", label: "Involvement", type: "select", options: options("involvement") }
        ],
        onRowCreate: ({ inputs: { kind, name } }) => kind.addEventListener("change", () => name.setAttribute("list", SUBJECT_LISTS[kind.value]))
      }],
      run: ({ subjects }) => write("case_subject", subjects.map(({ kind, name, involvement }) => subjectArgs(item, { p_kind: kind, p_name: name, p_involvement: involvement })))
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

  function subjectRow(item, subject) {
    const target = subject.target_id && findTargetById(subject.target_id);
    const group = subject.group_id && findGroupById(subject.group_id);
    const file = target ? { label: "Open target file", open: () => openTarget(target) } : group ? { label: "Open organization file", open: () => openGroup(group) } : null;
    const [kind, detail] = subject.target_id ? ["Target file", [subject.status, subject.affiliation]] : subject.group_id ? ["Organization", [subject.threat && `Street threat: ${subject.threat.label}`]] : ["Not on file", []];
    const named = item.entries.filter((note) => Number(note.details.subject) === subject.id).length;
    return toned(compose("tr", "",
      cell(compose("div", "ledger-name", file ? linkButton(subject.name, `${file.label} for ${subject.name}`, file.open) : element("strong", "", subject.name), element("small", "", [kind, ...detail].filter(Boolean).join(" · ")))),
      cell(tag(subject.involvementOf), "ledger-fit"),
      cell(linkButton(plural(named, "entry", "entries"), `Entries and involvement of ${subject.name}`, () => openSubject(item, subject, file)), "ledger-fit")
    ), subject.involvementOf.tone);
  }

  const linkedCases = (item) => [...reachable(), ...notices()].flatMap((other) => item.links.filter(({ id }) => id === other.id).map(({ reason }) => ({ ...other, reason })));

  const openLinker = (item, spec) => openLinks(dialog, { kicker, title: item.code, ...spec });

  function openCaseLinks(item) {
    const linked = linkedCases(item);
    openLinker(item, {
      id: "case-links",
      heading: "Linked cases",
      emptyText: "There is no other case you can link.",
      sources: [{
        id: "link", label: "Case", submitLabel: "Link cases", note: "The link is shown on both cases, to agents who may read both.",
        options: caseOptions(reachable().filter((other) => other !== item && !linked.some(({ id }) => id === other.id))),
        columns: [{ name: "reason", label: "Connection", maxLength: 240 }],
        run: (rows) => write("case_link", rows.map(({ ref, reason }) => ({ p_case: item.id, p_linked: Number(ref), p_reason: reason || null })))
      }],
      linked: caseOptions(linked.filter((other) => !other.moved)),
      unlink: (ids) => write("case_link", ids.map((id) => ({ p_case: item.id, p_linked: Number(id), p_remove: true })))
    });
  }

  function linkedCard(item, other) {
    return toned(card({ label: `${other.code} · ${other.statusOf.label}`, title: other.title, description: other.reason, action: other.moved ? "Read the notice" : "Open case", onClick: () => openCase(other.id) }), other.statusOf.tone);
  }

  function openEntry(item, kind) {
    const cited = item.entries.filter((note) => note.kind !== SITREP).toReversed();
    const protects = kind !== SITREP && !item.joint && !joint;
    openForm(item.code, kind === SITREP ? "Update situation" : "Log entry", {
      submitLabel: "Add entry",
      again: kind !== SITREP && ["text", "seized", "cites", "image"],
      note: text(`${joint ? "commission" : "watchtower"}.cases.${kind === SITREP ? "sitrep" : "entry"}`),
      fields: [
        { name: "kind", label: "Entry type", type: "select", value: kind, options: options("case_entry") },
        { name: "subject", label: "Subject", type: "select", options: [NONE, ...toOptions(item.subjects, (subject) => subject.name)] },
        ...(item.concerned.length ? [{ name: "concerned", label: "Agent concerned", type: "select", options: [{ value: "", label: "The whole case" }, ...toOptions(item.concerned)] }] : []),
        ...provenanceFields(codes, text),
        { name: "seized", label: "Item seized", maxLength: 120 },
        { name: "quantity", label: "Quantity", type: "number", min: 1, max: 9999, step: 1, value: "1" },
        ...(protects ? [protectedField(protectedEntry(item.node), "case")] : []),
        entryField("Entry", { required: true }),
        ...(cited.length ? [{ name: "cites", label: "Based on entries", type: "checkboxes", options: cited.map((note) => ({ value: note.id, label: `${note.title}: ${excerpt(note.text, 60)}` })) }] : []),
        images.field()
      ],
      onChange: ({ kind: chosen }, form) => {
        for (const name of ["seized", "quantity"]) showField(form, name, chosen === EVIDENCE);
        for (const name of ENTRY_ONLY) if (form.querySelector(`[name="${name}"]`)) showField(form, name, chosen !== SITREP);
      },
      run: async ({ kind: chosen, subject, concerned, seized, quantity, text: body, image, cites = [], ...values }) => {
        const entry = chosen !== SITREP;
        const hidden = entry && isProtected(values);
        const imageId = entry && image ? await images.upload({ kind: "case", id: item.id, file: image, ...(hidden && { purpose: "restricted" }) }) : null;
        return write("case_entry", {
          p_case: item.id,
          p_kind: chosen,
          p_text: body,
          p_subject: entry && subject ? Number(subject) : null,
          p_agent: entry && concerned ? Number(concerned) : null,
          p_item: seized || null,
          p_quantity: quantity ? Number(quantity) : null,
          p_image: imageId,
          p_details: entry ? { ...readProvenance(values), cites } : null,
          p_restricted: hidden
        });
      }
    });
  }


  const openDocument = (item) => openForm(item.code, "Case document", revisionForm({
    submitLabel: "Save document",
    note: text("watchtower.cases.document"),
    field: documentField("text", "Case document", { required: true }),
    base: item.summary,
    save: (body, base) => write("case_document", { p_id: item.id, p_text: body, p_base: base })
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
          note: "The case history keeps the earlier assessment and your reason (SOP C.1.3).",
          fields: [{ name: "reliability", label: "Reliability", type: "select", value: note.details.reliability, options: options("reliability", note.details.reliability) }, noteField("Reason", { required: true })],
          run: ({ reliability, text: reason }) => write("case_assess", { p_case: item.id, p_entry: note.id, p_reliability: reliability, p_text: reason })
        })
      ]
    });
  }

  const logEntry = (item, note) => ({
    ...note,
    visual: note.details.image && imageLink(note.details.image),
    ...(item.can_log && note.no && note.kind !== SITREP ? { onOpen: () => openAssess(item, note), openLabel: `Reassess ${entryCode(note.no)}` } : {})
  });

  function openPurchase(item) {
    const option = ({ purchase_id: id, division, memo }) => ({ value: id, label: [id, division, clipText(memo ?? "", 60)].filter(Boolean).join(" · ") });
    const call = (ids, remove) => write("case_purchase", ids.map((id) => ({ p_case: item.id, p_purchase_id: id, p_remove: remove })));
    openLinker(item, {
      id: "case-budget",
      heading: "Purchases",
      emptyText: "There is no purchase on the ledger to link.",
      sources: [{ id: "link", label: "Purchase ID", submitLabel: "Link purchases", note: "A purchase linked from the budget ledger counts its held and spent funds toward this case.", options: purchases.filter(({ purchase_id: id }) => !item.purchases.some((row) => row.purchase_id === id)).map(option), run: (rows) => call(rows.map(({ ref }) => ref), false) }],
      linked: item.purchases.map(option),
      unlink: (ids) => call(ids, true)
    });
  }

  const memoOptions = (rows) => toOptions(rows, (memo) => `${memoCode(memo.id)} · ${codeOf("memo_kind", memo.kind).label} · ${clipText(memo.subject, 60)}`);

  function openMemo(item) {
    const call = (ids, remove) => write("case_memo", ids.map((id) => ({ p_case: item.id, p_memo: Number(id), p_remove: remove })));
    openLinker(item, {
      id: "case-memo",
      heading: "Memos and tips",
      emptyText: "There is no memo or tip to link.",
      sources: [{ id: "link", label: "Memo or tip", submitLabel: "Link memos", note: "Linking an NCPD tip that is awaiting review marks it acknowledged.", options: memoOptions(memos.filter((memo) => !memo.linked)), run: (rows) => call(rows.map(({ ref }) => ref), false) }],
      linked: memoOptions(item.memos),
      unlink: (ids) => call(ids, true)
    });
  }

  function caseLogTable(item) {
    const rows = item.entries.map((entry) => {
      const note = logEntry(item, entry);
      const date = getWorldStampPresentation(note.addedAt);
      const title = element("strong", "note-title", note.onOpen ? linkButton(note.title, note.openLabel, note.onOpen) : note.title);
      return toned(compose("tr", "",
        compose("td", "ledger-name", title),
        compose("td", "", note.addedAt && timeTag(date?.label ?? note.addedAt, date?.iso ?? note.addedAt), note.author && element("span", "note-meta", note.author)),
        compose("td", "case-log-entry", prose(note.text, "note-text"), note.visual, markTag(note.classification), note.meta && element("span", "note-meta", note.meta))
      ), note.tone);
    });
    return dataTable(["Entry", "Logged at / by", "Details"], rows, { className: "ledger case-log", emptyText: "No entries recorded." });
  }

  function reviewerBlock(item) {
    const own = item.reviewers.find(({ id }) => id === getAccess().userId);
    const markRead = button(own?.current ? "Read acknowledged" : own ? "Review again" : "Mark as read", async () => {
      markRead.disabled = true;
      say("");
      try {
        const notice = await write("case_review", { p_id: item.id, p_seen: item.updated_at });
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
    return [heading(`CASE REVIEWERS (${formatCount(item.reviewers.length)})`), ...(can("oversight") ? [] : [compose("div", "button-row", markRead)]), dataTable(["Reviewer", "Reviewed at"], rows, { className: "ledger", emptyText: "No reviews acknowledged." })];
  }

  const evidenceTable = (item) => dataTable(["Item", "Qty", "Logged"], item.evidence.map((note) => compose("tr", "",
      cell(compose("span", "ledger-item", note.details.image && images.frame(images.byId(note.details.image), { size: "icon", open: false, caption: false }), compose("span", "ledger-name", describe(element("strong", "", [entryCode(note.no), note.details.item].filter(Boolean).join(" ")), note.text), element("small", "", note.meta)))),
      cell(formatCount(note.details.quantity ?? 1), "ledger-count"),
      compose("td", "ledger-fit", getWorldDateLabel(note.addedAt), element("small", "", note.author)))), { className: "ledger", emptyText: "No evidence logged." });

  const purchaseTable = (item) => dataTable(["Purchase ID", "Reason", "Held", "Spent"], item.purchases.map((row) => compose("tr", "", cell(row.purchase_id, "ledger-fit"), cell(compose("span", "", row.memo ?? "—", element("small", "", [row.division, row.object_code].filter(Boolean).join(" · ")))), cell(formatEddies(row.held), "ledger-end"), cell(formatEddies(row.spent), "ledger-end"))), { className: "ledger", emptyText: "No purchases linked." });

  function budgetBlock(item) {
    if (!sees("watchtower.note")) return [];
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

  const viewOf = (item) => views.get(item.id) ?? views.set(item.id, {}).get(item.id);

  function subjectNode(subject) {
    const target = subject.target_id && findTargetById(subject.target_id);
    const group = subject.group_id && findGroupById(subject.group_id);
    const detail = subject.involvementOf.label;
    if (target) return targetNode(target, { images, tone: toneOf(target.status), open: can("watchtower.file") ? () => openTarget(target) : undefined, detail });
    if (group) return groupNode(group, { open: () => openGroup(group), detail });
    return { id: `subject-${subject.id}`, glyph: subject.group_id ? "organization" : "runner", name: subject.name, detail, facts: factsOf([["Affiliation", subject.affiliation], ["Status", subject.status], ["File", subject.target_id || subject.group_id ? undefined : "Not on file"]]) };
  }

  const memberNode = (member, detail) => agentNode(member, { detail, open: personnel.canOpen(member.user_id) ? () => void personnel.open(member.user_id) : undefined });

  function connectionsOf(item) {
    const focus = caseNode(item, { size: "core", detail: item.statusOf.label, name: item.code });
    const subjects = item.subjects.map((subject) => ({ subject, node: subjectNode(subject) }));
    const team = [...(item.lead ? [memberNode({ user_id: item.lead, agent_name: item.lead_name }, "Case lead")] : []), ...(item.concerned.length ? [] : item.agents.filter(({ user_id: id }) => id !== item.lead)).map((member) => memberNode(member, "Case team"))];
    const officers = (item.concerned.length ? [] : item.ncpd).map((member) => ({ ...memberNode(member, "NCPD team"), icon: "ncpd" }));
    const concerned = item.concerned.map((agent) => ({ id: `concerned-${agent.id}`, glyph: "agent", name: agent.label, detail: "Agent concerned", tone: "warning" }));
    const linked = linkedCases(item);
    const added = connected(item);
    const filed = subjects.flatMap(({ subject, node }) => {
      const group = subject.target_id && subjects.find(({ subject: other }) => other.group_id && findGroupById(other.group_id)?.members.some(({ record }) => record.id === subject.target_id));
      return group ? [{ from: node.id, to: group.node.id, kind: affiliationLink(findTargetById(subject.target_id).affiliation), words: ["Affiliation", "Individuals"] }] : [];
    });
    return {
      layout: "core", focus,
      sectors: [
        { id: "subjects", label: "Subjects", nodes: subjects.map(({ node }) => node) },
        { id: "team", label: "Team", nodes: [...team, ...officers] },
        { id: "concerned", label: "Agents concerned", nodes: concerned },
        { id: "linked", label: "Linked cases", nodes: linked.map((other) => caseNode(other, { open: () => openCase(other.id) })) },
        ...added.map(({ id, label, nodes }) => ({ id, label, nodes }))
      ],
      links: [
        ...subjects.map(({ subject, node }) => ({ from: focus.id, to: node.id, kind: involvementLink(subject.involvement), words: ["Subjects", "Named in"] })),
        ...team.map((node, index) => ({ from: node.id, to: focus.id, kind: index || !item.lead ? "assigned" : "command", words: ["Assigned to", index || !item.lead ? "Case team" : "Case lead"] })),
        ...officers.map((node) => ({ from: node.id, to: focus.id, kind: "assigned", words: ["Assigned to", "NCPD team"] })),
        ...concerned.map((node) => ({ from: focus.id, to: node.id, kind: "associate", words: ["Agents concerned", "Concerned in"] })),
        ...linked.map((other) => ({ from: focus.id, to: `case-${other.id}`, kind: "shared", words: ["Linked cases", "Linked cases"], note: other.reason })),
        ...filed,
        ...added.flatMap(({ links }) => links(focus.id))
      ],
      names: { associate: "On record", suspected: "Unverified", shared: "Linked case", command: "Lead" }
    };
  }

  function chronologyOf(item) {
    const log = item.entries.filter(({ withheld }) => !withheld);
    const turns = item.history.filter((note) => note.kind !== "EDIT" && !note.withheld);
    const nameOf = (note) => note.title.replace(/^#\d+ · /, "").split(" · ")[0];
    const nodeOf = (note) => {
      const { onOpen, meta } = logEntry(item, note);
      return {
        id: `entry-${note.id}`, glyph: note.kind === EVIDENCE ? "item" : note.kind === SITREP ? "paper" : "event", mono: note.no ? String(note.no) : "", at: instantOf(note.addedAt),
        name: nameOf(note), detail: note.reliability?.label ?? note.author, tone: note.tone === "log" ? undefined : note.tone, code: getWorldDateTimeLabel(note.addedAt), text: excerpt(note.text ?? "", 420),
        facts: factsOf([["By", note.author], ["Record", meta]]), actions: onOpen ? [["Reassess", onOpen]] : []
      };
    };
    const known = new Set(log.map(({ id }) => id));
    const about = Map.groupBy(log, (note) => item.subjects.find(({ id }) => id === Number(note.details.subject))?.name ?? "");
    const due = item.due_on && { id: "due", glyph: "open", at: instantOf(item.due_on), name: "Deadline", detail: getWorldDateLabel(item.due_on), tone: item.overdue ? "danger" : "warning" };
    const stamps = [...log, ...turns].map(({ addedAt }) => addedAt).concat(item.due_on ?? []);
    return {
      layout: "lanes",
      lanes: [
        { label: "Case", icon: "documents", nodes: [...turns.map(nodeOf), ...(due ? [due] : [])] },
        ...[...about].toSorted(([a], [b]) => Boolean(a) - Boolean(b)).map(([name, notes]) => ({ label: name || "Whole case", icon: name ? "personnel" : "command", nodes: notes.map(nodeOf) }))
      ],
      links: log.flatMap((note) => (note.details.cites ?? []).filter((id) => known.has(id)).map((id) => ({ from: `entry-${note.id}`, to: `entry-${id}`, kind: "cites", words: ["Based on", "Used by"] }))),
      ticks: dayTicks(stamps), now: item.closed_at ? undefined : nowIn(stamps),
      names: { item: "Evidence", paper: "Situation report", event: "Entry", open: "Deadline", cites: "Based on" }
    };
  }

  function caseTabs(item) {
    const added = related(item);
    const evidence = added.filter(({ id }) => id === "evidence");
    return fileTabs(viewOf(item), [
      { id: "log", label: "Case log", count: item.entries.length, draw: () => [item.can_log && compose("div", "button-row", button("Log entry", () => openEntry(item))), caseLogTable(item)] },
      { id: "chronology", label: "Chronology", draw: () => [projected(viewOf(item), { label: `Chronology of ${item.code}`, noun: ["event"], emptyText: "No entries recorded." }, chronologyOf(item))] },
      { id: "connections", label: "Connections", draw: () => [projected(viewOf(item), { label: `Connections of ${item.code}` }, connectionsOf(item))] },
      { id: "evidence", label: "Evidence", count: item.evidence.length + sumOf(evidence, ({ count }) => count), draw: () => [
        ...evidence.flatMap(({ draw }) => draw()),
        evidence.length > 0 && item.evidence.length > 0 && heading("LOGGED ON THE CASE"),
        (item.evidence.length > 0 || !evidence.length) && evidenceTable(item)
      ] },
      ...(office?.tabs(item) ?? []),
      ...added.filter(({ id }) => id !== "evidence")
    ]);
  }

  function renderCase(item) {
    const linked = linkedCases(item);
    detailEl.replaceChildren(
      recordHead({ icon: joint ? "commission" : item.node, kicker: joint ? "COMMISSION // JOINT CASE" : `${holderLabel(item)} // CASE FILE`, title: item.title, code: item.code, meta: `Updated ${getWorldDateLabel(item.updated_at)}`, mark: item.concerned.length ? item.standing : item.statusOf }),
      ...(office?.next(item, closeAction(item)) ?? []),
      compose("div", "record-actions",
        ...actionBar(caseActions(item)),
        paperwork.contextBar("case", item.id, item.code + " · " + item.title, { readOnly: !item.can_log || item.concerned.length > 0, parentMark: item.classification })),
      documentSheet({
        key: "case-file",
        label: "CASE FILE",
        facts: [
          { term: "Lead", description: compose("span", "", personnel.link(item.lead, item.lead_name, item.lead_name ?? "Unassigned"), lapsed(item, text)), tone: item.lead_lapsed ? "warning" : undefined },
          { term: "Held by", description: holderLabel(item) },
          { term: "Classification", description: recordMark("cases", item, item.code, (args) => write("reclassify", args)) },
          { term: "Deadline", description: item.due_on ? compose("span", "", getWorldDateLabel(item.due_on), item.overdue && element("small", "", "Overdue")) : "None", tone: item.overdue ? "danger" : undefined },
          { term: "Grounds", description: item.grounds.length ? compose("span", "", ...item.grounds.map((ground) => element("small", "", codeOf("case_ground", ground).label))) : "None recorded" },
          ...(item.concerned.length ? [] : [
            { term: "Team", description: personnel.links(item.agents) },
            { term: "NCPD team", description: item.ncpd.length ? compose("span", "", ...item.ncpd.map(releasedMember)) : "Not shared" }
          ]),
          ...(office?.facts(item) ?? []),
          { term: item.status === CASE_STATUS.REFERRED ? "Referred by" : "Filed by", description: compose("span", "", agentLabel(item.filer_name), element("small", "", getWorldDateLabel(item.created_at))) },
          ...(item.closed_at ? [{ term: "Closed", description: getWorldDateLabel(item.closed_at) }] : [])
        ],
        more: [
          heading(`OBJECTIVES (${item.done}/${item.objectives.length})`),
          ...objectives.draw(item.objectives, { owner: item, title: item.code, say, canTick: item.can_log, canEdit: item.can_manage, canAdd: item.can_manage, emptyText: "No objectives recorded." }),
          ...budgetBlock(item)
        ],
        main: [
          ...(office?.blocks(item) ?? []),
          ...(item.conclusion ? [heading("CONCLUSION"), notesList([{ ...item.conclusion, tone: "case" }], "")] : []),
          ...(item.situation || item.status !== CASE_STATUS.CLOSED ? [
            heading("CURRENT SITUATION", item.can_log && ["Update", () => openEntry(item, SITREP)]),
            item.situation ? notesList([logEntry(item, item.situation)], "") : element("p", "form-note", "No situation report recorded. An open case requires an entry or a situation report at least every 14 days (SOP D.6.2).")
          ] : []),
          heading(`SUBJECTS (${formatCount(item.subjects.length)})`, item.can_log && ["Add", () => openAddSubjects(item)]),
          listOr(item.subjects, (rows) => dataTable(["Subject", "Involvement", "Case log"], rows.map((subject) => subjectRow(item, subject)), { name: `Subjects of ${item.code}`, className: "ledger" }), "No subjects named."),
          documentBlock({ label: "CASE DOCUMENT", title: `${item.code} case document`, text: item.summary, empty: "No case document recorded.", stamp: revisionOf(item.history), actions: [item.can_document && ["Edit document", () => openDocument(item)]] }),
          caseTabs(item)
        ],
        side: [
          heading(`LINKED CASES (${formatCount(linked.length)})`, (item.can_log || item.can_manage) && ["Link", () => openCaseLinks(item)]),
          listOr(linked, (rows) => compose("div", "card-grid", ...rows.map((other) => linkedCard(item, other))), "No cases linked."),
          ...(item.origin ? [heading("ORIGIN"), notesList([originEntry(item)], "")] : []),
          heading("NCPD MEMOS AND TIPS", item.can_manage && ["Link", () => openMemo(item)]),
          notesList(item.memos.map(memoEntry), "No memos or tips linked."),
          ...reviewerBlock(item),
          historyBlock("CASE HISTORY", item.history)
        ]
      })
    );
  }

  function renderTip(memo) {
    detailEl.replaceChildren(
      recordHead({ icon: "commission", kicker: `COMMISSION // ${codeOf("memo_kind", memo.kind).label.toUpperCase()}`, title: memo.subject, code: memoCode(memo.id), meta: `Filed ${getWorldDateLabel(memo.created_at)}`, mark: codeOf("memo_status", memo.status) }),
      ...actionBar([...(opens() ? [["Open case", () => openCaseForm(null, { heading: `Open case from ${memoCode(memo.id)}`, note: "The case is linked to the original report.", title: memo.subject, body: memo.body, args: { p_memo: memo.id } })]] : []), ...(holdable().length ? [["Link to case", () => openLinkTip(memo)]] : [])]),
      documentSheet({
        key: "case-file",
        label: "TIP",
        facts: [{ term: "From", description: agentLabel(memo.filer_name) }, { term: "Classification", description: recordMark("memos", memo, memoCode(memo.id), (args) => write("reclassify", args)) }],
        main: [documentBlock({ label: "REPORT", title: memo.subject, text: memo.body })]
      })
    );
  }

  function openLinkTip(memo) {
    openForm(memoCode(memo.id), "Link to case", {
      submitLabel: "Link tip",
      note: "Linking a tip that is awaiting review marks it acknowledged.",
      fields: [{ name: "case", label: "Case", type: "select", options: caseOptions(holdable()), wide: true }],
      run: ({ case: id }) => write("case_memo", { p_case: Number(id), p_memo: memo.id, p_remove: false }, () => picker.select(id))
    });
  }

  function renderDetail(row) {
    detailEl.hidden = !row;
    if (!row) return detailEl.replaceChildren();
    if (row.moved) return detailEl.replaceChildren(...transferredSheet(row, text, cases.some(({ id }) => id === row.id) && (() => openRecord(row.id, "commission", "cases"))));
    (row.code ? renderCase : inbox.draw)(row);
  }

  const caseEntry = (item) => codedPick({
    title: item.title,
    detail: [item.status === CASE_STATUS.REFERRED ? `Referred by ${agentLabel(item.filer_name)}` : `${item.lead_name ?? "Unassigned"} · ${plural(item.subjects.length, "subject")}`, item.concerned.length > 0 && item.standing.label, item.steps[0]?.due && `${item.standing.by ?? "Due"} ${getRelativeLabel(item.steps[0].due)}`, item.lapse].filter(Boolean).join(" · "),
    code: item.code,
    tone: item.overdue || item.steps.some(({ due }) => isPast(due)) ? "danger" : item.lapse ? "warning" : item.statusOf.tone
  });
  const tipEntry = (memo) => codedPick({ title: memo.subject, detail: `${agentLabel(memo.filer_name)} · ${getWorldDateLabel(memo.created_at)}`, code: memoCode(memo.id), tone: codeOf("memo_kind", memo.kind).tone });
  const inbox = office?.inbox ?? {
    label: "NCPD tips", codeOf: (memo) => memoCode(memo.id), entry: tipEntry, draw: renderTip,
    rows: () => triages && sees("watchtower.investigate") ? tips : null,
    search: (memo) => [memoCode(memo.id), memo.subject, memo.body, memo.filer_name]
  };
  const introOf = () => joint ? "commission.joint" : !triages ? "commission.cases" : can("watchtower.lead") ? "watchtower.cases.manage" : "watchtower.cases";
  const groupOf = (row) => !row.code ? INBOX : joint || row.node === node ? row.status : ASSIGNED;

  function render() {
    const waiting = inbox.rows();
    part(rootEl, "intro").textContent = text(introOf());
    referEl.hidden = !can("watchtower.refer");
    addEl.hidden = !opens();
    const matches = textMatcher(searchEl.value);
    const rows = [...listed(), ...notices()];
    const shown = [...rows.filter((item) => matches(item.moved ? [item.code, TRANSFERRED] : caseSearchFields(item))), ...(waiting ?? []).filter((row) => matches(inbox.search(row)))];
    const statuses = options("case_status");
    const received = { value: INBOX, label: inbox.label };
    countStrip([...statuses.map(({ value, label }) => [label, rows.filter((item) => groupOf(item) === value).length]), ...(waiting ? [[inbox.label, waiting.length]] : [])], part(rootEl, "stats"));
    picker.drawList(listEl, {
      groups: groupByChoice(triages ? [{ value: ASSIGNED, label: "Assigned to you by COMMISSION" }, ...statuses, received] : [received, ...statuses], shown, groupOf),
      entry: (row) => row.moved ? transferredEntry(row) : row.code ? caseEntry(row) : inbox.entry(row),
      emptyText: noneShown("cases", rows.length + (waiting?.length ?? 0), notice)
    });
  }

  keepRecord(rootEl, picker, (key) => {
    searchEl.value = "";
    say("");
    picker.select(key);
  });

  for (const [control, event, handler] of [[searchEl, "input", render], [addEl, "click", () => openCaseForm()]]) control.addEventListener(event, handler);

  office?.connect({ detailEl, openForm, openCaseForm, write, say, select: (key) => picker.select(key), all: () => cases });

  return {
    render,
    listed,
    all: () => cases,
    refs: () => [...listed(), ...notices()],
    responsibilities: (id) => cases.filter((item) => item.node === node && item.lead === id && item.may.includes("assign")).map(responsibility),
    async setData(data) {
      office?.setData(data);
      codes = createCodeBook(data?.codes ?? []);
      cases = prepareCases(data?.cases ?? [], codes);
      moved = joint ? [] : prepareMoved(data?.moved ?? []).filter((row) => row.node === node);
      memos = data?.memos ?? [];
      tips = memos.filter((memo) => memo.kind === TIP && !memo.linked);
      purchases = data?.purchases ?? [];
      agents = data?.agents ?? [];
      notice = "";
      const current = cases;
      await images.load().catch(console.error);
      if (current === cases) render();
    },
    reset() {
      office?.setData();
      cases = [];
      moved = [];
      tips = [];
      memos = [];
      agents = [];
      objectives.reset();
      views.clear();
      purchases = [];
      codes = createCodeBook();
      notice = LOADING;
      searchEl.value = "";
      say("");
      render();
    }
  };
}
