import { blockHeading, button, classify, compose, element, kickerOf, marking, named, part } from "../../ui/dom.js";
import { createSection } from "../../ui/sections.js";
import { removalForm, renderForm } from "../../ui/forms.js";
import { unwrap, writer } from "../../db.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { NONE, asOptions, formatCount, recordCode, slugOf } from "../../rules/format.js";
import { agreementCode } from "../../rules/agreements.js";
import { SOP_ID } from "../../config.js";
import { documentPage, markdownDownload, verifiedDownload } from "../../ui/markdown.js";
import { documentField } from "../../rules/markdown.js";
import { LETTER_TEXT, letterFonts, renderLetter } from "./letterhead.js";
import { downloadPng } from "../../badges/export.js";
import { classificationField, combinedMark, reclassifyForm } from "../../ui/classification.js";

const LOADING = "Loading documents…";
const updatedLabel = (doc) => `Updated ${getWorldDateLabel(doc.updated_at)}`;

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
      return [combinedMark(access, row.classification, row.agreement_mark)?.marking, row.body].filter(Boolean).join("\n\n");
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
  const section = createDocumentsSection({ ...context, rootEl, letters: true, place: "Correspondence",
    canManage: () => can("documents.manage"), agreements: affairs.options, afterSave: affairs.load });
  const tray = part(rootEl, "documents");
  return { ...section, show(host) {
    if (tray.parentElement !== host) host.append(tray);
    section.show();
  } };
}

export function createDocumentsSection({ afterSave, back, backLabel, rootEl, dialog, feed, rpc, canManage, getAccess, letters = false, place, places = [], agreements = () => [], listed = () => true }) {
  const contentEl = part(rootEl, "documents");
  let documents = [];
  let notice = LOADING;
  let openId;
  let composing = false;
  const drafts = new Map();

  const type = letters ? "letters" : "documents";
  const kicker = kickerOf(rootEl);
  const markOf = (doc) => combinedMark(getAccess(), doc.classification, doc.agreement_mark);
  const indexButton = () => button(letters ? "← CORRESPONDENCE" : "← DOCUMENT INDEX", showCatalog);
  const returnButton = (id) => back && id && button(backLabel(), () => back(id));
  const placesOf = (doc) => places.length && !doc.letterhead && (places.filter((option) => doc.places?.includes(option.value)).map((option) => option.label).join(", ") || "Unassigned");
  const ownLetterhead = () => {
    const { agentName, rank, rankKey, badgeNodes } = getAccess();
    return { agent_name: agentName, rank, rank_key: rankKey, badge_nodes: badgeNodes };
  };
  const canWrite = () => getAccess().can("letters.write");
  const canEdit = (doc) => canManage() || (canWrite() && doc.letterhead?.user_id === getAccess().userId);
  const letterOf = ({ id, letterhead = ownLetterhead(), font = letterhead.font, size = letterhead.size, created_at: createdAt = new Date().toISOString(), title, body, classification, agreement_mark }) =>
    renderLetter({ letterhead, font, size, title, body, date: getWorldDateLabel(createdAt), reference: id ? recordCode("LTR", id) : "UNFILED", marking: markOf({ classification, agreement_mark }) });

  function closeDocument() {
    if (!letters) classify(rootEl, null);
    openId = undefined;
    composing = false;
  }

  function indexEntry(doc) {
    const from = doc.letterhead ? `From ${doc.letterhead.rank} ${doc.letterhead.agent_name}` : doc.description;
    const node = button("", () => openDocument(doc), "pick");
    node.append(...[compose("span", "pick-name", element("strong", "", doc.title), element("span", "data-label", [from, doc.agreement_id && agreementCode(doc.agreement_id), placesOf(doc), updatedLabel(doc)].filter(Boolean).join(" · "))), markOf(doc) && marking(markOf(doc)), element("span", "pick-code", `[${recordCode(letters ? "LTR" : "DOC", doc.id)}]`)].filter(Boolean));
    return node;
  }

  function draftList() {
    if (!letters || !drafts.size) return;
    const entries = [];
    const visible = new Set(agreements().map((option) => option.value));
    for (const [key, draft] of drafts) {
      const doc = draft.id && documents.find((d) => d.id === draft.id && d.updated_at === draft.updated_at);
      if (draft.id ? !doc || !canEdit(doc) : !canWrite()) continue;
      if (draft.agreement_id && !visible.has(String(draft.agreement_id))) continue;
      const title = draft.title || "Untitled letter";
      const pick = button("", () => openComposer(doc, {}, key), "pick");
      pick.append(compose("span", "pick-name", element("strong", "", title),
        element("span", "data-label", [draft.id && recordCode("LTR", draft.id), draft.agreement_id && agreementCode(draft.agreement_id)].filter(Boolean).join(" · "))),
        element("span", "pick-code", "Resume"));
      entries.push(pick);
    }
    if (entries.length) return compose("section", "stack", blockHeading(`SESSION DRAFTS (${formatCount(entries.length)})`), compose("div", "pick-list", ...entries));
  }

  function showCatalog() {
    closeDocument();
    const action = letters ? canWrite() && ["Write a new letter", () => openComposer(null, {}, Symbol()), "button-primary"] : canManage() && ["Add document", () => openEditor(), "button-primary"];
    const heading = blockHeading(`${letters ? "OUTBOUND TRAY" : "ARCHIVE INDEX"}${notice ? "" : ` (${formatCount(documents.length)})`}`, action);
    const catalog = documents.length ? compose("div", "pick-list", ...documents.map(indexEntry)) : element("p", "panel intro", notice || `No ${letters ? "letters" : "documents"} recorded.`);
    contentEl.replaceChildren(...[draftList(), heading, catalog].filter(Boolean));
  }

  const write = writer(rpc, feed.load);

  async function change(name, args, id) {
    let saved;
    const notice = await write(name, args, (result) => { saved = result ?? id; });
    if (notice) return notice;
    if (afterSave) await afterSave().catch(console.error);
    dialog.close();
    const doc = documents.find((entry) => entry.id === saved);
    if (doc) openDocument(doc);
    else showCatalog();
  }

  const save = (doc, { title, description, classification = doc?.classification, body, font, size, agreement }, letter = false) => change("schoolhouse_document_save", { p_id: doc?.id ?? null, p_title: title, p_description: description ?? doc?.description ?? null, p_body: body, p_classification: classification ?? null, p_seen: doc?.updated_at ?? null, p_letter: letter, p_font: font ?? null, p_size: size ? Number(size) : null, p_agreement: agreement ? Number(agreement) : null });

  const openForm = dialog.formIn(kicker);

  function openEditor(doc) {
    if (doc?.letterhead) return openComposer(doc);
    openForm(doc ? doc.title : "Add document", {
      submitLabel: doc ? "Save document" : "Add document",
      note: "The version it replaces is kept on record.",
      fields: [
        { name: "title", label: "Title", maxLength: 120, value: doc?.title ?? "", required: true, wide: true },
        { name: "description", label: "Card description", maxLength: 200, value: doc?.description ?? "", wide: true },
        ...(doc ? [] : [classificationField(getAccess(), type)]),
        documentField("body", "Document", { value: doc?.body ?? "", required: true, maxLength: undefined })
      ],
      run: (values) => save(doc, values)
    });
  }

  function openComposer(doc, preset = {}, draftKey) {
    closeDocument();
    if (!doc && !canWrite()) return showCatalog();
    composing = true;
    openId = doc?.id;
    const key = draftKey ?? (doc ? "letter-" + doc.id + "-" + doc.updated_at : preset.agreement_id ?? Symbol());
    const start = { ...doc, ...doc?.letterhead, ...preset, ...drafts.get(key) };
    const options = agreements();
    if (!doc && start.agreement_id && !options.some((option) => option.value === String(start.agreement_id))) return showCatalog();
    if (start.agreement_id && !options.some((option) => option.value === String(start.agreement_id))) {
      options.push({ value: String(start.agreement_id), label: agreementCode(start.agreement_id) + " (unavailable)", classification: start.agreement_mark });
    }
    const previewEl = element("div", "panel preview");
    let drawId = 0;
    const form = renderForm({
      submitLabel: doc ? "Save letter" : "File letter",
      note: "Your name, rank and badge are taken from your personnel record. A letter linked to an agreement may be read only by those cleared for external affairs.",
      fields: [
        { name: "title", label: "Subject", maxLength: 120, value: start.title ?? "", required: true, wide: true },
        ...(doc ? [] : [classificationField(getAccess(), type, start.classification)]),
        { name: "font", label: "Font", type: "select", value: start.font ?? LETTER_TEXT.font, options: asOptions([...letterFonts().keys()]) },
        { name: "size", label: "Text size", type: "number", min: LETTER_TEXT.min, max: LETTER_TEXT.max, step: 1, value: start.size ?? LETTER_TEXT.size },
        ...(options.length ? [{ name: "agreement", label: "Agreement", type: "select", searchable: true, value: start.agreement_id ? String(start.agreement_id) : "", options: [NONE, ...options], wide: true }] : []),
        { name: "body", label: "Letter", type: "textarea", rows: 16, value: start.body ?? "", required: true, rich: true }
      ],
      onSubmit: async (values) => {
        const result = await save(doc, values, true);
        if (!result) drafts.delete(key);
        return result;
      }
    });

    form.querySelector(".form-submit").append(button("Discard draft", () => { drafts.delete(key); showCatalog(); }));
    async function draw(event) {
      const id = ++drawId;
      const { title, body, classification, font, size } = form.elements;
      const values = { title: title.value, body: body.value, classification: classification ? classification.value || null : doc.classification, font: font.value, size: size.value };
      const agreement_id = Number(form.elements.agreement?.value) || null;
      values.agreement_mark = options.find((entry) => Number(entry.value) === agreement_id)?.classification;
      if (event?.target.name) drafts.set(key, { ...values, agreement_id, id: doc?.id, updated_at: doc?.updated_at });
      const svgText = await letterOf({ ...doc, ...values });
      if (id === drawId) previewEl.innerHTML = svgText;
    }

    form.addEventListener("input", (event) => draw(event).catch(console.error));
    draw().catch((error) => { previewEl.textContent = `Could not draw the letterhead. ${error.message ?? "Try again."}`; });
    const editor = compose("section", "panel stack", element("h3", "block-heading", doc ? "EDIT LETTER" : "WRITE A NEW LETTER"), form);
    contentEl.replaceChildren(compose("div", "document-toolbar", indexButton(), returnButton(start.agreement_id)), compose("div", "split-layout badge-layout", previewEl, editor));
  }

  const openAssign = (doc) => openForm(doc.title, { submitLabel: "Save assignments", note: "The same document is shown in every place selected. A place with no document its reader may open hides its DOCUMENTS tab.", fields: [{ name: "places", label: "Shown in", type: "checkboxes", value: doc.places ?? [], options: places }], run: (values) => change("document_assign", { p_id: doc.id, p_places: values.places, p_seen: doc.updated_at }, doc.id) });
  const openReclassify = (doc) => openForm(doc.title, reclassifyForm(getAccess(), type, doc, (args) => change("reclassify", args, doc.id)));
  const openRemove = (doc) => openForm(doc.title, removalForm(letters ? "letter" : "document", place, () => change("schoolhouse_document_remove", { p_id: doc.id, p_seen: doc.updated_at })));

  function letterDownload(doc) {
    return verifiedDownload("Download PNG", async () => {
      const row = await feed.current(doc);
      await downloadPng(await letterOf(row), slugOf(row.title) || "letter");
    });
  }

  function drawDocument(doc) {
    closeDocument();
    openId = doc.id;
    if (!doc.letterhead) classify(rootEl, markOf(doc));
    const toolbar = element("div", "document-toolbar");
    const access = getAccess();
    const owner = doc.letterhead ? doc.agreement_id && "commission" : doc.places?.length === 1 && doc.places[0];
    const allowClass = doc.id !== SOP_ID && (canEdit(doc) || access.can("documents.manage") || (owner && access.can("classify." + owner)));
    if (letters && markOf(doc)) toolbar.append(marking(markOf(doc)));
    if (allowClass) toolbar.append(button("Reclassify", () => openReclassify(doc)));
    toolbar.append(indexButton(), ...[returnButton(doc.agreement_id)].filter(Boolean), doc.letterhead ? letterDownload(doc) : markdownDownload(() => feed.source(doc, getAccess()), slugOf(doc.title) || "document"), ...(canEdit(doc) ? [button("Edit", () => openEditor(doc)), placesOf(doc) && button("Assign", () => openAssign(doc)), button("Remove", () => openRemove(doc))].filter(Boolean) : []), element("span", "data-label", updatedLabel(doc)));

    const article = doc.letterhead ? element("article", "document-letter") : documentPage(doc.body, doc.title);
    if (doc.letterhead) {
      article.setAttribute("aria-label", doc.title);
      letterOf(doc).then((svgText) => { article.innerHTML = svgText; }, (error) => { article.textContent = `Could not draw the letter. ${error.message ?? "Try again."}`; });
    }
    contentEl.replaceChildren(toolbar, article);
    return article;
  }

  const openDocument = (doc) => drawDocument(doc).scrollIntoView({ block: "start" });

  feed.listen((data) => {
    const own = data.filter((doc) => doc.id !== SOP_ID && Boolean(doc.letterhead) === letters && listed(doc));
    if (!notice && JSON.stringify(own) === JSON.stringify(documents)) return;
    documents = own;
    notice = "";
    for (const [key, draft] of drafts) if (draft.id && !own.some((row) => row.id === draft.id && row.updated_at === draft.updated_at)) drafts.delete(key);
    if (composing && (!openId || own.some((row) => row.id === openId))) return;
    if (composing) return showCatalog();
    const doc = documents.find((entry) => entry.id === openId);
    if (doc) drawDocument(doc);
    else showCatalog();
  });

  return {
    count: () => documents.length,
    reset() {
      documents = [];
      drafts.clear();
      notice = LOADING;
      showCatalog();
    },
    show: () => { if (!composing && !openId) showCatalog(); },
    open: (id) => { const doc = documents.find((entry) => entry.id === id); if (doc) openDocument(doc); },
    compose: (preset) => openComposer(null, preset),
    edit: (doc) => openEditor(doc),
    hide: closeDocument
  };
}

export function createPlacedDocuments({ rootEl, ...context }) {
  const place = rootEl.id.replace(/View$/, "");
  const sectionEl = createSection({ section: "documents", heading: "DOCUMENTS" }, named("div", "documents"));
  rootEl.append(sectionEl);
  const section = createDocumentsSection({ ...context, rootEl: sectionEl, canManage: () => false, listed: (doc) => doc.places?.includes(place) });
  return { ...section, el: sectionEl, item: { id: "documents", icon: "documents", label: "DOCUMENTS", capability: "documents.view" }, placed: () => section.count() > 0 };
}
