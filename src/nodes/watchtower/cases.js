import { actionBar, blockHeading as heading, button, card, cell, codedPick, compose, countStrip, element, fillRows, gauge, itemVisual, kickerOf, marking, part, readout, sheetHead, statList, tableWrap, tag, toned, writeTo } from "../../ui/dom.js";
import { createPicker, focusPressed } from "../../ui/navigation.js";
import { editTabs, notesList } from "../../ui/dialog.js";
import { showField } from "../../ui/forms.js";
import { fromWorldDateInput, getWorldDateLabel, toWorldDateInput } from "../../rules/dates.js";
import { agentLabel, clipText, formatCount, formatEddies, noneShown, plural, textMatcher, titleCase } from "../../rules/format.js";
import { CASE_STATUS, EVIDENCE, RELEASABLE, TIP, caseCode, caseSearchFields, imagesOf, memoCode, names, prepareCases } from "../../rules/cases.js";
import { createCodeBook, noteField } from "../../rules/watchtower.js";
import { renderMarkdown } from "../academy/markdown.js";
import { readersField } from "../callbox/index.js";

const LOADING = "Loading cases…";
const BUCKET = "case-files";
const IMAGE_EDGE = 1600;
const IMAGE_LIMIT = 2097152;
const SIGNED_FOR = 3600;
const SUBJECT_KINDS = [{ value: "target", label: "Target file" }, { value: "group", label: "Gang file" }, { value: "name", label: "Name not on file" }];
const SUBJECT_LISTS = { target: "watchtowerTargetSuggestions", group: "watchtowerAffiliationSuggestions", name: "" };
const keyOf = (row) => row.code ?? memoCode(row.id);

async function toWebp(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.convertToBlob({ type: "image/webp", quality: 0.85 });
}

export function createCases({ rootEl, dialog, getSupabaseClient, can, clearance, text, getAccess, getCodes, findTarget, findGroup, openTarget, openGroup, write }) {
  const searchEl = part(rootEl, "search");
  const addEl = part(rootEl, "add");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const kicker = kickerOf(rootEl);
  const say = writeTo(part(rootEl, "status"));
  const picker = createPicker({ keyOf, onPick: renderDetail });
  let cases = [];
  let tips = [];
  let memos = [];
  let memoCodes = createCodeBook();
  let purchases = [];
  let agents = [];
  let urls = new Map();
  let notice = LOADING;

  const codeOf = (category, code) => getCodes().get(category, code) ?? { label: code };
  const memoLabel = (category, code) => memoCodes.get(category, code) ?? { label: titleCase(code) };
  const options = (category) => getCodes().list(category);
  const openForm = (title, heading, block) => dialog.open({ kicker, title, blocks: [dialog.form({ heading, ...block })] });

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

  const caseForm = (item, tip) => ({
    submitLabel: item ? "Save case" : "Open case",
    note: item ? "Every change is logged to the case." : "Opens the case with you or the chosen lead in charge.",
    fields: [
      { name: "title", label: "Title", maxLength: 120, required: true, wide: true, value: item?.title ?? tip?.subject ?? "" },
      { name: "grounds", label: "Grounds (SOP D.2)", type: "checkboxes", options: options("case_ground"), value: item?.grounds ?? [], required: true },
      noteField("Summary", { name: "summary", required: true, value: item?.summary ?? clipText(tip?.body ?? "", 1000) }),
      { name: "lead", label: "Case lead", type: "select", value: item?.lead ?? getAccess().userId, options: agents.filter((agent) => agent.can_lead).map((agent) => ({ value: agent.user_id, label: agent.agent_name })) },
      { name: "due", label: "Deadline", type: "date", value: toWorldDateInput(item?.due_on) },
      { name: "budget", label: "Budget (€$)", type: "number", min: 1, step: 0.01, value: item?.budget ?? "" },
      { name: "team", label: "Case team", type: "checkboxes", options: agents.map((agent) => ({ value: agent.user_id, label: `${agent.agent_name} · ${agent.rank}` })), value: item?.team.map((member) => member.user_id) ?? [] }
    ],
    run: async (values) => {
      let id;
      const saved = await write("watchtower_case_save", {
        p_id: item?.id ?? null,
        p_title: values.title,
        p_grounds: values.grounds,
        p_summary: values.summary,
        p_due: fromWorldDateInput(values.due),
        p_budget: values.budget ? Number(values.budget) : null,
        p_lead: values.lead || null,
        p_team: values.team,
        p_seen: item?.updated_at ?? null
      }, (result) => {
        id = result;
        picker.select(caseCode(result));
      });
      return saved ?? (tip ? write("watchtower_case_memo", { p_case: id, p_memo: tip.id }) : undefined);
    }
  });

  const openCaseForm = (item, tip) => openForm(item?.code ?? "Open case", item ? "Edit case" : tip ? `Open case from ${memoCode(tip.id)}` : "Open case", caseForm(item, tip));

  const statusChange = (item, status, label, field, extra = []) => openForm(item.code, label, {
    submitLabel: label,
    fields: [...extra, noteField(field.label, { required: field.required })],
    run: ({ text: note, into }) => write("watchtower_case_status", { p_id: item.id, p_status: status, p_text: note, p_into: into ? Number(into) : null, p_seen: item.updated_at })
  });

  const linkable = (except) => cases.filter((other) => other !== except && other.status !== CASE_STATUS.CLOSED && other.can_manage);
  const caseOptions = (rows) => rows.map((row) => ({ value: String(row.id), label: `${row.code} · ${row.title}` }));

  function caseActions(item) {
    const control = can("watchtower.control");
    const release = item.status !== CASE_STATUS.REFERRED && can("callbox.manage") ? [["Release to NCPD", () => openRelease(item)]] : [];
    if (!item.can_manage) return release;
    return [
      ["Edit case", () => openCaseForm(item)],
      ...(item.status === CASE_STATUS.REFERRED ? [
        ["Accept", () => statusChange(item, CASE_STATUS.OPEN, "Accept referral", { label: "Note" })],
        ...(linkable(item).length ? [["Fold into case", () => statusChange(item, CASE_STATUS.CLOSED, "Fold into case", { label: "Note" }, [{ name: "into", label: "Case", type: "select", options: caseOptions(linkable(item)) }])]] : []),
        ["Decline", () => statusChange(item, CASE_STATUS.CLOSED, "Decline referral", { label: "Reason for declining", required: true })]
      ] : []),
      ...(item.status === CASE_STATUS.OPEN ? [["Close case", () => statusChange(item, CASE_STATUS.CLOSED, "Close case", { label: "Closing summary", required: true })]] : []),
      ...(item.status === CASE_STATUS.CLOSED && control ? [["Reopen", () => statusChange(item, CASE_STATUS.OPEN, "Reopen case", { label: "Reason", required: true })]] : []),
      ...release,
      ...(control ? [["Remove", () => openForm(item.code, "Remove case", { submitLabel: "Remove case", note: "Remove this case from the Watchtower? A copy stays in the database, and linked memos are unlinked.", fields: [], run: () => write("watchtower_case_remove", { p_id: item.id }) })]] : [])
    ];
  }

  function openRelease(item) {
    const releaseForm = dialog.form({
      submitLabel: "Release to the NCPD",
      note: text("watchtower.cases.release"),
      fields: [
        readersField({ can, clearance }, item.released_to),
        { name: "note", label: "Note to the NCPD", type: "textarea", rows: 3, maxLength: 1000, value: item.release_note ?? "" },
        { name: "subjects", label: "Subjects", type: "checkboxes", options: item.subjects.map((subject) => ({ value: String(subject.id), label: subject.name })), value: item.subjects.filter((subject) => subject.released).map((subject) => String(subject.id)), required: true },
        { name: "entries", label: "Entries", type: "checkboxes", options: item.notes.filter((note) => RELEASABLE.has(note.kind)).map((note) => ({ value: note.id, label: `${note.title}: ${clipText(note.text, 80)}` })), value: item.released_entries }
      ],
      run: ({ readers, note, subjects, entries }) => write("watchtower_case_release", { p_case: item.id, p_readers: readers, p_note: note, p_subjects: subjects.map(Number), p_entries: entries })
    });
    const withdraw = dialog.form({ submitLabel: "Withdraw release", note: "Take this bulletin out of the Callbox? The case does not change.", fields: [], run: () => write("watchtower_case_release", { p_case: item.id, p_readers: null, p_note: null, p_subjects: null, p_entries: null }) });
    dialog.open({ kicker, title: item.code, blocks: [{ type: "tabs", id: "case-release", heading: "NCPD release", tabs: [{ id: "release", label: item.released_to ? "Update" : "Release", block: releaseForm }, ...(item.released_to ? [{ id: "withdraw", label: "Withdraw", block: withdraw }] : [])] }] });
  }

  const subjectCall = (item, args) => write("watchtower_case_subject", { p_case: item.id, p_subject: null, p_kind: null, p_name: null, p_involvement: null, p_remove: false, ...args });

  function openAddSubject(item) {
    openForm(item.code, "Add subject", {
      submitLabel: "Add subject",
      fields: [
        { name: "kind", label: "Subject", type: "select", options: SUBJECT_KINDS },
        { name: "name", label: "Name", maxLength: 100, list: SUBJECT_LISTS.target, required: true },
        { name: "involvement", label: "Involvement", type: "select", options: options("involvement") }
      ],
      onChange: ({ kind }, form) => form.elements.name.setAttribute("list", SUBJECT_LISTS[kind]),
      run: ({ kind, name, involvement }) => subjectCall(item, { p_kind: kind, p_name: name, p_involvement: involvement })
    });
  }

  function openSubject(item, subject, file) {
    const edit = dialog.form({ submitLabel: "Save involvement", fields: [{ name: "involvement", label: "Involvement", type: "select", value: subject.involvement, options: options("involvement") }], run: ({ involvement }) => subjectCall(item, { p_subject: subject.id, p_involvement: involvement }) });
    const remove = dialog.form({ submitLabel: "Remove subject", note: `Take ${subject.name} off ${item.code}? The case log keeps the record.`, fields: [], run: () => subjectCall(item, { p_subject: subject.id, p_remove: true }) });
    dialog.open({
      kicker,
      title: subject.name,
      blocks: [
        file && { type: "actions", actions: [[file.label, file.open]] },
        ...(item.can_log ? [editTabs("case-subject", item.code, edit, remove)] : [])
      ]
    });
  }

  function subjectCard(item, subject) {
    const target = subject.target_id && findTarget(subject.name);
    const group = subject.group_id && findGroup(subject.name);
    const file = target ? { label: "Open target file", open: () => openTarget(target) } : group ? { label: "Open gang file", open: () => openGroup(group) } : null;
    const description = target ? [target.status, target.affiliation].filter(Boolean).join(" · ") : group ? "Gang file" : "Not on file";
    const onClick = item.can_log ? () => openSubject(item, subject, file) : file?.open;
    return toned(card({ label: subject.involvementOf.label, title: subject.name, description, action: file && (target ? "Target file" : "Gang file"), onClick }), subject.involvementOf.tone);
  }

  const objectiveCall = (item, args) => write("watchtower_case_objective", { p_case: item.id, p_id: null, p_text: null, p_due: null, p_done: null, p_remove: false, ...args });
  const objectiveFields = (objective) => [
    { name: "text", label: "Objective", maxLength: 200, required: true, wide: true, value: objective?.text ?? "" },
    { name: "due", label: "Due", type: "date", value: toWorldDateInput(objective?.dueOn) }
  ];

  function openObjective(item, objective) {
    const edit = { submitLabel: objective ? "Save objective" : "Add objective", fields: objectiveFields(objective), run: ({ text: body, due }) => objectiveCall(item, { p_id: objective?.id ?? null, p_text: body, p_due: fromWorldDateInput(due) }) };
    if (!objective) return openForm(item.code, "Add objective", edit);
    const remove = dialog.form({ submitLabel: "Remove objective", note: "Take this objective off the case? The case log keeps the record.", fields: [], run: () => objectiveCall(item, { p_id: objective.id, p_remove: true }) });
    dialog.open({ kicker, title: item.code, blocks: [editTabs("case-objective", "Objective", dialog.form(edit), remove)] });
  }

  function objectiveRow(item, objective) {
    const input = Object.assign(element("input"), { type: "checkbox", checked: objective.done, disabled: !item.can_log });
    input.addEventListener("change", () => objectiveCall(item, { p_id: objective.id, p_done: input.checked }).then((result) => result && say(result), (error) => {
      input.checked = !input.checked;
      say(`Could not save the objective. ${error.message || "Try again."}`);
    }));
    const due = [objective.dueOn && `Due ${getWorldDateLabel(objective.dueOn)}`, objective.done && objective.doneBy && `Done by ${objective.doneBy}`].filter(Boolean).join(" · ");
    const label = compose("label", "", input, ` ${objective.text}`, toned(element("small", "data-label", objective.overdue ? `Overdue · ${due}` : due), objective.overdue ? "danger" : undefined));
    return compose("div", "objective", label, item.can_manage && button("Edit", () => openObjective(item, objective)));
  }

  function openEntry(item) {
    openForm(item.code, "Log entry", {
      submitLabel: "Add entry",
      note: "Images are converted to WebP and kept with the case. Only the case team and INVESTIGATIONS flag holders can see them.",
      fields: [
        { name: "kind", label: "Entry type", type: "select", options: options("case_entry") },
        { name: "subject", label: "Subject", type: "select", options: [{ value: "", label: "None" }, ...item.subjects.map((subject) => ({ value: String(subject.id), label: subject.name }))] },
        { name: "item", label: "Item seized", maxLength: 120 },
        { name: "quantity", label: "Quantity", type: "number", min: 1, max: 9999, step: 1, value: "1" },
        noteField("Entry", { required: true }),
        { name: "image", label: "Image", type: "file", accept: "image/png, image/jpeg, image/webp", wide: true }
      ],
      onChange: ({ kind }, form) => {
        for (const name of ["item", "quantity"]) showField(form, name, kind === EVIDENCE);
      },
      run: async ({ kind, subject, item: seized, quantity, text: body, image }) => write("watchtower_case_entry", {
        p_case: item.id,
        p_kind: kind,
        p_text: body,
        p_subject: subject ? Number(subject) : null,
        p_item: seized || null,
        p_quantity: quantity ? Number(quantity) : null,
        p_image: image ? await upload(item, image) : null
      })
    });
  }

  function linkDialog(item, title, id, link, unlink) {
    const tabs = [{ id: "link", label: "Link", block: dialog.form(link) }, ...(unlink ? [{ id: "unlink", label: "Unlink", block: dialog.form(unlink) }] : [])];
    dialog.open({ kicker, title: item.code, blocks: [{ type: "tabs", id, heading: title, tabs }] });
  }

  function openPurchase(item) {
    const linked = item.purchases.map(({ purchase_id: id, memo }) => ({ value: id, label: `${id} · ${clipText(memo ?? "", 60)}` }));
    const open = purchases.filter(({ purchase_id: id }) => !item.purchase_ids.includes(id)).map(({ purchase_id: id, division, memo }) => ({ value: id, label: `${id} · ${division} · ${clipText(memo ?? "", 60)}` }));
    linkDialog(item, "Budget", "case-budget",
      { submitLabel: "Link purchase", note: "Link a purchase on the budget ledger so its held and spent funds count toward this case.", fields: [{ name: "id", label: "Purchase ID", type: "select", options: open, wide: true }], run: ({ id }) => write("watchtower_case_purchase", { p_case: item.id, p_purchase_id: id, p_remove: false }) },
      linked.length && { submitLabel: "Unlink purchase", fields: [{ name: "id", label: "Purchase ID", type: "select", options: linked, wide: true }], run: ({ id }) => write("watchtower_case_purchase", { p_case: item.id, p_purchase_id: id, p_remove: true }) });
  }

  const memoOption = (memo) => ({ value: String(memo.id), label: `${memoCode(memo.id)} · ${memoLabel("memo_kind", memo.kind).label} · ${clipText(memo.subject, 60)}` });

  function openMemo(item) {
    linkDialog(item, "Callbox", "case-memo",
      { submitLabel: "Link memo", note: "Linking an NCPD tip that is awaiting review marks it acknowledged.", fields: [{ name: "id", label: "Memo or tip", type: "select", options: memos.filter((memo) => !memo.case_id).map(memoOption), wide: true }], run: ({ id }) => write("watchtower_case_memo", { p_case: item.id, p_memo: Number(id), p_remove: false }) },
      item.memos.length && { submitLabel: "Unlink memo", fields: [{ name: "id", label: "Memo or tip", type: "select", options: item.memos.map(memoOption), wide: true }], run: ({ id }) => write("watchtower_case_memo", { p_case: item.id, p_memo: Number(id), p_remove: true }) });
  }

  function evidenceTable(item) {
    const body = element("tbody");
    const wrap = tableWrap(["Item", "Qty", "Logged", "By"], body);
    wrap.querySelector("table").classList.add("ledger");
    fillRows(body, item.evidence.map((note) => compose("tr", "",
      cell(compose("span", "ledger-item", note.details.image && urls.has(note.details.image) && itemVisual({ image: urls.get(note.details.image) }), compose("span", "ledger-name", element("strong", "", note.details.item), element("small", "", note.text)))),
      cell(formatCount(note.details.quantity ?? 1), "ledger-count"),
      cell(getWorldDateLabel(note.addedAt)),
      cell(note.author))), "No evidence logged.");
    return wrap;
  }

  function purchaseTable(item) {
    const body = element("tbody");
    const wrap = tableWrap(["Purchase ID", "Reason", "Held", "Spent"], body);
    wrap.querySelector("table").classList.add("ledger");
    fillRows(body, item.purchases.map((row) => compose("tr", "", cell(row.purchase_id, "ledger-fit"), cell(compose("span", "", row.memo ?? "—", element("small", "", [row.division, row.object_code].filter(Boolean).join(" · ")))), cell(formatEddies(row.held), "ledger-end"), cell(formatEddies(row.spent), "ledger-end"))), "No purchases linked.");
    return wrap;
  }

  const logEntry = (note) => ({ ...note, meta: [note.meta, note.released && "Released to the NCPD"].filter(Boolean).join(" · "), visual: note.details.image && imageLink(note.details.image) });
  const memoEntry = (memo) => ({ title: `${memoCode(memo.id)} · ${memo.subject}`, addedAt: memo.created_at, text: clipText(memo.body, 280), author: agentLabel(memo.filer_name), meta: [memoLabel("memo_kind", memo.kind).label, memoLabel("memo_status", memo.status).label].join(" · "), tone: memoLabel("memo_kind", memo.kind).tone });

  function originEntry({ origin }) {
    const record = findTarget(origin.name);
    const link = record ? { onOpen: () => openTarget(record), openLabel: `Open target file for ${origin.name}` } : {};
    return origin.note ? { ...origin.note, title: `Trace on ${origin.name}`, ...link } : { title: origin.name, text: "Referred from this target file.", ...link };
  }

  function releaseLine(item) {
    if (!item.released_to) return "Not released";
    return compose("span", "", marking(clearance(item.released_to)), element("small", "", `${agentLabel(item.released_by_name)} · ${getWorldDateLabel(item.released_at)}`));
  }

  function renderCase(item) {
    const committed = item.spent + item.held;
    const budget = Number(item.budget) || 0;
    detailEl.replaceChildren(
      sheetHead(`${item.code} // ${item.statusOf.label}`, item.title, compose("div", "tag-list", tag({ label: item.statusOf.label, tone: item.statusOf.tone }), marking(clearance("watchtower.investigate")))),
      statList([
        { label: "Lead", value: item.lead_name ?? "Unassigned" },
        { label: "Team", value: formatCount(item.team.length) },
        { label: "Subjects", value: formatCount(item.subjects.length) },
        { label: "Objectives", value: `${item.done}/${item.objectives.length}` },
        { label: "Deadline", value: item.due_on ? getWorldDateLabel(item.due_on) : "None", meta: item.overdue ? "Overdue" : "" }
      ]),
      readout([
        { term: "Grounds (SOP D.2)", description: compose("span", "", ...item.grounds.map((ground) => element("small", "", codeOf("case_ground", ground).label))) },
        { term: item.status === CASE_STATUS.REFERRED ? "Referred by" : "Filed by", description: agentLabel(item.filer_name) },
        { term: "Filed", description: getWorldDateLabel(item.created_at) },
        ...(item.closed_at ? [{ term: "Closed", description: getWorldDateLabel(item.closed_at) }] : []),
        { term: "Team", description: item.team.map((member) => member.agent_name).join(", ") || "—" },
        { term: "NCPD release", description: releaseLine(item) }
      ]),
      element("p", "note-text", item.summary),
      ...actionBar(caseActions(item)),
      heading("SUBJECTS", item.can_log && ["Add subject", () => openAddSubject(item)]),
      compose("div", "card-grid", ...item.subjects.map((subject) => subjectCard(item, subject))),
      heading("OBJECTIVES", item.can_manage && ["Add objective", () => openObjective(item)]),
      item.objectives.length ? compose("div", "field-checks objective-list", ...item.objectives.map((objective) => objectiveRow(item, objective))) : element("p", "form-note", "No objectives recorded."),
      heading("CASE LOG", item.can_log && ["Log entry", () => openEntry(item)]),
      notesList(item.notes.map(logEntry).reverse(), "No entries recorded."),
      heading("EVIDENCE LOCKER"),
      evidenceTable(item),
      heading("BUDGET", item.can_manage && ["Link purchase", () => openPurchase(item)]),
      readout([
        { term: "Budget", description: budget ? formatEddies(budget) : "None set" },
        { term: "Spent", description: formatEddies(item.spent) },
        { term: "Held", description: formatEddies(item.held) },
        ...(budget ? [{ term: "Remaining", description: formatEddies(budget - committed) }] : [])
      ]),
      ...(budget ? [gauge(committed, budget)] : []),
      purchaseTable(item),
      heading("CALLBOX", item.can_manage && ["Link memo", () => openMemo(item)]),
      notesList(item.memos.map(memoEntry), "No memos or tips linked."),
      ...(item.origin ? [heading("ORIGIN"), notesList([originEntry(item)], "")] : [])
    );
  }

  function renderTip(memo) {
    const kind = memoLabel("memo_kind", memo.kind);
    const status = memoLabel("memo_status", memo.status);
    const page = compose("article", "document-page", renderMarkdown(memo.body));
    page.setAttribute("aria-label", memo.subject);
    detailEl.replaceChildren(
      sheetHead(`${memoCode(memo.id)} // ${kind.label}`, memo.subject, compose("div", "tag-list", tag(status), marking(clearance(memo.required_capability)))),
      readout([{ term: "From", description: agentLabel(memo.filer_name) }, { term: "Filed", description: getWorldDateLabel(memo.created_at) }]),
      page,
      ...actionBar([["Open case", () => openCaseForm(null, memo)], ...(linkable().length ? [["Link to case", () => openLinkTip(memo)]] : [])])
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
  }

  const caseEntry = (item) => codedPick({
    title: item.title,
    detail: item.status === CASE_STATUS.REFERRED ? `Referred by ${agentLabel(item.filer_name)}` : `${item.lead_name ?? "Unassigned"} · ${plural(item.subjects.length, "subject")}`,
    code: item.code,
    tone: item.overdue ? "danger" : item.statusOf.tone
  });
  const tipEntry = (memo) => codedPick({ title: memo.subject, detail: `${agentLabel(memo.filer_name)} · ${getWorldDateLabel(memo.created_at)}`, code: memoCode(memo.id), tone: memoLabel("memo_kind", memo.kind).tone });

  function render() {
    const investigate = can("watchtower.investigate");
    part(rootEl, "intro").textContent = text(investigate ? "watchtower.cases.manage" : "watchtower.cases");
    addEl.hidden = !investigate;
    const matches = textMatcher(searchEl.value);
    const shown = cases.filter((item) => matches(caseSearchFields(item)));
    const shownTips = tips.filter((memo) => matches([memoCode(memo.id), memo.subject, memo.body, memo.filer_name]));
    const statuses = options("case_status");
    countStrip([...statuses.map(({ value, label }) => [label, cases.filter((item) => item.status === value).length]), ...(investigate ? [["NCPD tips", tips.length]] : [])], part(rootEl, "stats"));
    picker.drawList(listEl, {
      groups: [...statuses.map(({ value, label }) => ({ label, rows: shown.filter((item) => item.status === value) })), { label: "NCPD tips", rows: shownTips }].filter(({ rows }) => rows.length),
      entry: (row) => row.code ? caseEntry(row) : tipEntry(row),
      emptyText: noneShown("cases", cases.length, notice)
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
    forTarget: (id) => cases.filter((item) => names(item, { targetIds: [id] })),
    forGroup: (group) => cases.filter((item) => names(item, { targetIds: group.members.map(({ record }) => record.id), groupId: group.id })),
    async setData(data) {
      cases = prepareCases(data?.cases ?? [], getCodes());
      memos = data?.memos ?? [];
      tips = memos.filter((memo) => memo.kind === TIP && !memo.case_id);
      memoCodes = createCodeBook(data?.memo_codes ?? []);
      purchases = data?.purchases ?? [];
      agents = data?.agents ?? [];
      notice = "";
      urls = await sign(imagesOf(cases)).catch(() => new Map());
      render();
    },
    reset() {
      cases = [];
      tips = [];
      memos = [];
      urls = new Map();
      notice = LOADING;
      searchEl.value = "";
      say("");
      render();
    }
  };
}
