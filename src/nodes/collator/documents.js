import { actionBar, button, codedPick, compose, element, groupHead, kickerOf, part, recordHead } from "../../ui/dom.js";
import { createSection } from "../../ui/sections.js";
import { createPicker, keepRecord } from "../../ui/navigation.js";
import { removalForm, renderForm } from "../../ui/forms.js";
import { unwrap, writer } from "../../db.js";
import { byDay, getWorldDateLabel } from "../../rules/dates.js";
import { NONE, asOptions, formatCount, noneShown, recordCode, slugOf, textMatcher } from "../../rules/format.js";
import { agreementCode } from "../../rules/agreements.js";
import { SOP_ID } from "../../config.js";
import { documentPage, documentSheet, markdownDownload, verifiedDownload } from "../../ui/markdown.js";
import { documentField } from "../../rules/markdown.js";
import { LETTER_TEXT, letterFonts, renderLetter } from "./letterhead.js";
import { downloadPng } from "../../badges/export.js";
import { classificationField, readMark, recordMark } from "../../ui/classification.js";

export function createDocumentFeed(getSupabaseClient, manuals = false) {
  const listeners = new Set();
  let loadId = 0;
  let editor;
  let held = new Map();
  const STAMP = "id, updated_at, agreement_id, agreement_mark, places";
  const stampOf = ({ updated_at, agreement_id, agreement_mark, places }) => JSON.stringify([updated_at, agreement_id, agreement_mark, places]);
  const query = (columns = "id, title, description, body, classification, letterhead, agreement_id, agreement_mark, places, created_at, updated_at") => getSupabaseClient().from("schoolhouse_documents").select(columns);
  const listed = (request) => manuals ? request.contains("places", ["manuals"]) : request.not("places", "cs", "{manuals}");
  async function current(doc) {
    const row = await unwrap(query().eq("id", doc.id).maybeSingle());
    if (!row || row.updated_at !== doc.updated_at) throw new Error("Reopen the document to check your access and its current version.");
    return row;
  }
  return {
    current,
    all: () => [...held.values()].filter((doc) => doc.id !== SOP_ID),
    async source(doc, access) {
      const row = await current(doc);
      return [access.marks.of(row.classification, row.agreement_mark)?.label, row.body].filter(Boolean).join("\n\n");
    },
    listen: (listener) => listeners.add(listener),
    edit: (doc) => editor?.(doc),
    setEditor: (open) => { editor = open; },
    async load() {
      const id = ++loadId;
      const stamps = await unwrap(listed(query(STAMP)).order("title", { ascending: true }));
      const changed = stamps.filter((row) => !held.has(row.id) || stampOf(held.get(row.id)) !== stampOf(row)).map((row) => row.id);
      const fresh = changed.length ? await unwrap(query().in("id", changed)) : [];
      if (id !== loadId) return;
      const rows = new Map([...held, ...fresh.map((row) => [row.id, row])]);
      held = new Map(stamps.filter((row) => rows.has(row.id)).map((row) => [row.id, rows.get(row.id)]));
      const data = [...held.values()];
      listeners.forEach((listener) => listener(data));
    },
    reset() {
      loadId += 1;
      held = new Map();
    }
  };
}

export function createCorrespondence({ rootEl, can, affairs, ...context }) {
  const parts = [...rootEl.children].filter((el) => !el.matches(".section-head"));
  const section = createDocumentsSection({ ...context, rootEl, letters: true, place: "Correspondence",
    canManage: () => can("documents.manage"), agreements: affairs.options, afterSave: affairs.load });
  return { ...section, show(host) { if (parts[0].parentElement !== host) host.append(...parts); } };
}

export function createDocumentsSection({ afterSave, openAgreement, rootEl, dialog, feed, rpc, canManage, getAccess, pages = [rootEl], letters = false, place, places = [], agreements = () => [], listed = () => true }) {
  const searchEl = part(rootEl, "search");
  const addEl = part(rootEl, "add");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const type = letters ? "letters" : "documents";
  const LOADING = `Loading ${type}…`;
  const codeOf = (doc) => recordCode(doc.letterhead ? "LTR" : "DOC", doc.id);
  const picker = createPicker({ keyOf: (doc) => doc.id, nameOf: codeOf, onPick: renderRecord });
  const openForm = dialog.formIn(kickerOf(rootEl));
  const drafts = new Map();
  let documents = [];
  let notice = LOADING;

  const senderOf = ({ letterhead }) => letterhead && `${letterhead.rank} ${letterhead.agent_name}`;
  const placesOf = (doc) => places.filter((option) => doc.places?.includes(option.value)).map((option) => option.label).join(", ") || "Unassigned";
  const ownLetterhead = () => {
    const { agentName, rank, rankKey, badgeNodes } = getAccess();
    return { agent_name: agentName, rank, rank_key: rankKey, badge_nodes: badgeNodes };
  };
  const canWrite = () => getAccess().can("letters.write");
  const canAdd = () => letters ? canWrite() : canManage();
  const canEdit = (doc) => canManage() || (canWrite() && doc.letterhead?.user_id === getAccess().userId);
  const letterOf = ({ id, letterhead = ownLetterhead(), font = letterhead.font, size = letterhead.size, created_at: createdAt = new Date().toISOString(), title, body, classification, agreement_mark }) =>
    renderLetter({ letterhead, font, size, title, body, date: getWorldDateLabel(createdAt), reference: id ? recordCode("LTR", id) : "UNFILED", marking: getAccess().marks.of(classification, agreement_mark) });

  const write = writer(rpc, feed.load);

  async function change(name, args, id) {
    const notice = await write(name, args, (result) => picker.select(result ?? id));
    if (notice) return notice;
    if (afterSave) await afterSave().catch(console.error);
    dialog.close();
    render();
  }

  const save = (doc, { title, description, classification, body, font, size, agreement }, letter = false) => change("schoolhouse_document_save", { p_id: doc?.id ?? null, p_title: title, p_description: description ?? doc?.description ?? null, p_body: body, p_classification: readMark(classification) ?? null, p_seen: doc?.updated_at ?? null, p_letter: letter, p_font: font ?? null, p_size: size ? Number(size) : null, p_agreement: agreement ? Number(agreement) : null }, doc?.id);

  function openEditor(doc) {
    if (doc?.letterhead) return openComposer(doc);
    openForm(doc ? doc.title : "Add document", {
      submitLabel: doc ? "Save document" : "Add document",
      note: "The version it replaces is kept on record.",
      fields: [
        { name: "title", label: "Title", maxLength: 120, value: doc?.title ?? "", required: true, wide: true },
        { name: "description", label: "Summary", maxLength: 200, value: doc?.description ?? "", wide: true },
        ...(doc ? [] : [classificationField(type)]),
        documentField("body", "Document", { value: doc?.body ?? "", required: true, maxLength: undefined })
      ],
      run: (values) => save(doc, values)
    });
  }

  function openComposer(doc, preset = {}, key = doc ? `letter-${doc.id}-${doc.updated_at}` : preset.agreement_id ?? Symbol()) {
    const start = { ...doc, ...doc?.letterhead, ...preset, ...drafts.get(key) };
    const options = agreements();
    if (start.agreement_id && !options.some((option) => option.value === String(start.agreement_id))) {
      options.push({ value: String(start.agreement_id), label: agreementCode(start.agreement_id) + " (unavailable)", classification: start.agreement_mark });
    }
    const pageEl = element("div", "document-letter");
    let drawId = 0;
    const form = renderForm({
      submitLabel: doc ? "Save letter" : "File letter",
      note: "Your name, rank, and badge are taken from your personnel record. A letter linked to an agreement may be read only by those cleared for external affairs.",
      fields: [
        { name: "title", label: "Subject", maxLength: 120, value: start.title ?? "", required: true, wide: true },
        ...(doc ? [] : [classificationField(type, { value: start.classification })]),
        { name: "font", label: "Font", type: "select", value: start.font ?? LETTER_TEXT.font, options: asOptions([...letterFonts().keys()]) },
        { name: "size", label: "Text size", type: "number", min: LETTER_TEXT.min, max: LETTER_TEXT.max, step: 1, value: start.size ?? LETTER_TEXT.size },
        ...(options.length ? [{ name: "agreement", label: "Agreement", type: "select", searchable: true, value: start.agreement_id ? String(start.agreement_id) : "", options: [NONE, ...options], wide: true }] : []),
        { name: "body", label: "Letter", type: "textarea", rows: 16, value: start.body ?? "", required: true, rich: true }
      ],
      onSubmit: async (values) => {
        const result = await save(doc, values, true);
        if (!result && drafts.delete(key)) render();
        return result;
      }
    });
    form.querySelector(".form-submit").append(button("Discard draft", () => { drafts.delete(key); dialog.close(); render(); }));

    async function draw(event) {
      const id = ++drawId;
      const { title, body, classification, font, size } = form.elements;
      const values = { title: title.value, body: body.value, classification: classification ? readMark(classification.value) : doc.classification, font: font.value, size: size.value };
      const agreement_id = Number(form.elements.agreement?.value) || null;
      values.agreement_mark = options.find((entry) => Number(entry.value) === agreement_id)?.classification;
      if (event?.target.name) {
        const started = !drafts.has(key);
        drafts.set(key, { ...values, agreement_id, id: doc?.id, updated_at: doc?.updated_at });
        if (started) render();
      }
      const svgText = await letterOf({ ...doc, ...values });
      if (id === drawId) pageEl.innerHTML = svgText;
    }

    form.addEventListener("input", (event) => draw(event).catch(console.error));
    draw().catch((error) => { pageEl.textContent = `Could not draw the letterhead. ${error.message ?? "Try again."}`; });
    dialog.open({ kicker: kickerOf(rootEl), title: doc ? doc.title : "Write letter", blocks: [{ type: "content", content: compose("div", "paper-composer", form, compose("div", "stack paper-preview", pageEl)) }] });
  }

  const openAssign = (doc) => openForm(doc.title, { submitLabel: "Save assignments", note: "The same document is shown in every place selected. A place with no document its reader may open hides its DOCUMENTS tab.", fields: [{ name: "places", label: "Shown in", type: "checkboxes", value: doc.places ?? [], options: places }], run: (values) => change("document_assign", { p_id: doc.id, p_places: values.places, p_seen: doc.updated_at }, doc.id) });
  const classificationTag = (doc) => recordMark(type, doc, doc.title, (args) => change("reclassify", args, doc.id), doc.agreement_mark);
  const openRemove = (doc) => openForm(doc.title, removalForm(letters ? "letter" : "document", place, () => change("schoolhouse_document_remove", { p_id: doc.id, p_seen: doc.updated_at })));

  const letterDownload = (doc) => verifiedDownload("Download PNG", async () => {
    const row = await feed.current(doc);
    await downloadPng(await letterOf(row), slugOf(row.title) || "letter");
  });

  const actionsFor = (doc) => [
    ...(letters ? [classificationTag(doc)] : []),
    ...(canEdit(doc) ? [["Edit", () => openEditor(doc)]] : []),
    ...(canEdit(doc) && places.length ? [["Assign", () => openAssign(doc)]] : []),
    ...(canEdit(doc) ? [["Remove", () => openRemove(doc)]] : []),
    ...(doc.agreement_id && agreements().some((option) => option.value === String(doc.agreement_id)) ? [["Open agreement", () => openAgreement(doc.agreement_id)]] : []),
    doc.letterhead ? letterDownload(doc) : markdownDownload(() => feed.source(doc, getAccess()), slugOf(doc.title) || "document")
  ];

  function letterPage(doc) {
    const page = element("article", "document-letter");
    page.setAttribute("aria-label", doc.title);
    letterOf(doc).then((svgText) => { page.innerHTML = svgText; }, (error) => { page.textContent = `Could not draw the letter. ${error.message ?? "Try again."}`; });
    return page;
  }

  function renderRecord(doc) {
    detailEl.hidden = !doc;
    if (!doc) return detailEl.replaceChildren();
    detailEl.replaceChildren(
      recordHead({ icon: "collator", kicker: `COLLATOR // ${letters ? "LETTER" : "DOCUMENT"}`, title: doc.title, code: codeOf(doc), meta: `Updated ${getWorldDateLabel(doc.updated_at)}` }),
      ...actionBar(actionsFor(doc)),
      letters ? letterPage(doc) : documentSheet({
        key: "document-record",
        label: "DOCUMENT",
        facts: [
          { term: "Summary", description: doc.description },
          { term: "Classification", description: classificationTag(doc) },
          { term: "Shown in", description: places.length > 0 && placesOf(doc) }
        ],
        main: [documentPage(doc.body, doc.title)]
      })
    );
  }

  function draftList() {
    const visible = new Set(agreements().map((option) => option.value));
    const entries = [...drafts].flatMap(([key, draft]) => {
      const doc = draft.id && documents.find((row) => row.id === draft.id);
      if (draft.id ? !doc || !canEdit(doc) : !canWrite()) return [];
      if (draft.agreement_id && !visible.has(String(draft.agreement_id))) return [];
      const entry = codedPick({ title: draft.title || "Untitled letter", detail: [draft.id && recordCode("LTR", draft.id), draft.agreement_id && agreementCode(draft.agreement_id)].filter(Boolean).join(" · "), code: "DRAFT", tone: "warning" });
      entry.addEventListener("click", () => openComposer(doc, {}, key));
      return [entry];
    });
    return entries.length ? [compose("div", "pick-list", groupHead({ label: "Unfinished", count: formatCount(entries.length) }, "h3"), ...entries)] : [];
  }

  const entryFor = (doc) => codedPick({ title: doc.title, detail: senderOf(doc) || doc.description || getWorldDateLabel(doc.updated_at), code: codeOf(doc) });

  function render() {
    if (addEl) addEl.hidden = !canAdd();
    const matches = textMatcher(searchEl.value);
    const shown = documents.filter((doc) => matches([codeOf(doc), doc.title, doc.description, doc.body, senderOf(doc), doc.agreement_id && agreementCode(doc.agreement_id), !letters && placesOf(doc)]));
    picker.drawList(listEl, {
      groups: letters ? byDay(shown.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)), (doc) => doc.created_at) : places.length ? [...Map.groupBy(shown, placesOf)].map(([label, rows]) => ({ label, rows })) : shown.length ? [{ label: "On file", rows: shown }] : [],
      entry: entryFor,
      emptyText: noneShown(type, documents.length, notice)
    });
    listEl.prepend(...draftList());
  }

  for (const page of pages) keepRecord(page, picker, (id) => {
    searchEl.value = "";
    picker.select(id);
  });
  searchEl.addEventListener("input", render);
  addEl?.addEventListener("click", () => letters ? openComposer() : openEditor());
  feed.listen((data) => {
    const own = data.filter((doc) => doc.id !== SOP_ID && Boolean(doc.letterhead) === letters && listed(doc));
    if (!notice && JSON.stringify(own) === JSON.stringify(documents)) return;
    documents = own;
    notice = "";
    for (const [key, draft] of drafts) if (draft.id && !own.some((row) => row.id === draft.id && row.updated_at === draft.updated_at)) drafts.delete(key);
    render();
  });

  return {
    count: () => documents.length,
    reset() {
      documents = [];
      drafts.clear();
      notice = LOADING;
      searchEl.value = "";
      render();
    },
    show() {},
    compose: (preset) => openComposer(null, preset),
    edit: openEditor
  };
}

export function createPlacedDocuments({ rootEl, ...context }) {
  const place = rootEl.id.replace(/View$/, "");
  const el = createSection({ section: "documents", heading: "DOCUMENTS", search: "Search title or text…", journal: "document list" });
  rootEl.append(el);
  const section = createDocumentsSection({ ...context, rootEl: el, canManage: () => false, listed: (doc) => doc.places?.includes(place) });
  return { ...section, el, item: { id: "documents", icon: "documents", label: "DOCUMENTS", capability: "documents.view" }, placed: () => section.count() > 0 };
}
