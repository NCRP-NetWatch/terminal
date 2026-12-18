import { button, classify, compose, element, groupHead, kickerOf, marking, part } from "../../ui/dom.js";
import { removalForm, renderForm } from "../../ui/forms.js";
import { unwrap, writer } from "../../db.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { NONE, asOptions, plural, recordCode, slugOf } from "../../rules/format.js";
import { agreementCode } from "../../rules/collator.js";
import { SOP_ID } from "./sop.js";
import { documentPage, markdownDownload } from "../../ui/markdown.js";
import { documentField } from "../../rules/markdown.js";
import { LETTER_TEXT, letterFonts, renderLetter } from "../collator/letterhead.js";
import { downloadPng } from "../../badges/export.js";
import { classificationField, reclassifyForm } from "../../ui/classification.js";

const LOADING = "Loading documents…";
const updatedLabel = (doc) => `Updated ${getWorldDateLabel(doc.updated_at)}`;

export function createDocumentFeed(getSupabaseClient) {
  const listeners = new Set();
  let loadId = 0;
  let editor;
  return {
    listen: (listener) => listeners.add(listener),
    edit: (doc) => editor?.(doc),
    setEditor: (open) => { editor = open; },
    async load() {
      const id = ++loadId;
      const data = await unwrap(getSupabaseClient().from("schoolhouse_documents").select("id, title, description, body, classification, letterhead, agreement_id, places, created_at, updated_at").order("title", { ascending: true }));
      if (id !== loadId) return;
      listeners.forEach((listener) => listener(data));
    },
    reset() {
      loadId += 1;
    }
  };
}

export function createDocumentsSection({ rootEl, dialog, feed, rpc, canManage, getAccess, letters = false, place = "ACADEMY", places = [], agreements = () => [], onLoad = () => {}, listed = () => true }) {
  const contentEl = part(rootEl, "documents");
  let documents = [];
  let notice = LOADING;
  let openId;
  let composing = false;
  let draft = {};

  const type = letters ? "letters" : "documents";
  const kicker = kickerOf(rootEl);
  const markOf = (doc) => getAccess().classification(doc.classification);
  const indexButton = () => button("← DOCUMENT INDEX", showCatalog);
  const placesOf = (doc) => places.length && !doc.letterhead && (places.filter((option) => doc.places?.includes(option.value)).map((option) => option.label).join(", ") || "Unassigned");
  const ownLetterhead = ({ agentName, rank, rankKey, badgeNodes } = getAccess()) => ({ agent_name: agentName, rank, rank_key: rankKey, badge_nodes: badgeNodes });
  const canWrite = () => getAccess().can("letters.write");
  const canEdit = (doc) => doc.id === SOP_ID ? getAccess().can("command.override") : canManage() || (canWrite() && doc.letterhead?.user_id === getAccess().userId);
  const letterOf = ({ id, letterhead = ownLetterhead(), font = letterhead.font, size = letterhead.size, created_at: createdAt = new Date().toISOString(), title, body, classification }) =>
    renderLetter({ letterhead, font, size, title, body, date: getWorldDateLabel(createdAt), reference: id ? recordCode("LTR", id) : "UNFILED", marking: getAccess().classification(classification) });

  function closeDocument() {
    classify(rootEl, null);
    openId = undefined;
    composing = false;
  }

  function indexEntry(doc) {
    const from = doc.letterhead ? `From ${doc.letterhead.rank} ${doc.letterhead.agent_name}` : doc.description;
    const node = button("", () => openDocument(doc), "pick");
    node.append(...[compose("span", "pick-name", element("strong", "", doc.title), element("span", "data-label", [from, doc.agreement_id && agreementCode(doc.agreement_id), placesOf(doc), updatedLabel(doc)].filter(Boolean).join(" · "))), markOf(doc) && marking(markOf(doc)), element("span", "pick-code", `[${recordCode(letters ? "LTR" : "DOC", doc.id)}]`)].filter(Boolean));
    return node;
  }

  function showCatalog() {
    closeDocument();
    const actions = [letters ? canWrite() && button("Write a new letter", () => openComposer(), "button-primary") : canManage() && button("Add document", () => openEditor(), "button-primary")].filter(Boolean);
    const tools = actions.length ? [compose("div", "document-toolbar", ...actions)] : [];
    if (!documents.length) return contentEl.replaceChildren(...tools, element("p", "panel intro", notice || `No ${letters ? "letters" : "documents"} recorded.`));

    const catalog = compose("div", "pick-list", groupHead({ label: letters ? "OUTBOUND TRAY" : "ARCHIVE INDEX", count: plural(documents.length, letters ? "letter" : "document") }, "h3"), ...documents.map(indexEntry));
    contentEl.replaceChildren(...tools, catalog);
  }

  const write = writer(rpc, feed.load);

  async function change(name, args, id) {
    let saved;
    const notice = await write(name, args, (result) => { saved = result ?? id; });
    if (notice) return notice;
    dialog.close();
    const doc = documents.find((entry) => entry.id === saved);
    if (doc) openDocument(doc);
    else showCatalog();
  }

  const save = (doc, { title, description, classification = doc?.classification, body, font, size, agreement }, letter = false) => change("schoolhouse_document_save", { p_id: doc?.id ?? null, p_title: title, p_description: description ?? doc?.description ?? null, p_body: body, p_required_capability: classification ?? null, p_seen: doc?.updated_at ?? null, p_letter: letter, p_font: font ?? null, p_size: size ? Number(size) : null, p_agreement: agreement ? Number(agreement) : null });

  const openForm = dialog.formIn(kicker);

  function openEditor(doc) {
    if (doc?.letterhead) return openComposer(doc);
    openForm(doc ? doc.title : "Add document", {
      submitLabel: doc ? "Save document" : "Add document",
      note: "The version it replaces is kept in the database.",
      fields: [
        { name: "title", label: "Title", maxLength: 120, value: doc?.title ?? "", required: true, wide: true },
        { name: "description", label: "Card description", maxLength: 200, value: doc?.description ?? "", wide: true },
        ...(doc ? [] : [classificationField(getAccess(), type)]),
        documentField("body", "Document", { value: doc?.body ?? "", required: true, maxLength: undefined })
      ],
      run: (values) => save(doc, values)
    });
  }

  function openComposer(doc, preset = {}) {
    closeDocument();
    composing = true;
    const start = doc ? { ...doc, ...doc.letterhead } : { ...draft, ...preset };
    const previewEl = element("div", "panel preview");
    let drawId = 0;
    const form = renderForm({
      submitLabel: doc ? "Save letter" : "File letter",
      note: "Name, rank, and badge come from the author's personnel record when the letter is first filed. Line breaks are kept, and the page grows with the letter.",
      fields: [
        { name: "title", label: "Subject", maxLength: 120, value: start.title ?? "", required: true, wide: true },
        ...(doc ? [] : [classificationField(getAccess(), type, start.classification)]),
        { name: "font", label: "Font", type: "select", value: start.font ?? LETTER_TEXT.font, options: asOptions([...letterFonts().keys()]) },
        { name: "size", label: "Text size", type: "number", min: LETTER_TEXT.min, max: LETTER_TEXT.max, step: 1, value: start.size ?? LETTER_TEXT.size },
        ...(agreements().length ? [{ name: "agreement", label: "Agreement", type: "select", value: start.agreement_id ? String(start.agreement_id) : "", options: [NONE, ...agreements()], wide: true }] : []),
        { name: "body", label: "Letter", type: "textarea", rows: 16, value: start.body ?? "", required: true, rich: true }
      ],
      onSubmit: async (values) => {
        const result = await save(doc, values, true);
        if (!doc) draft = {};
        return result;
      }
    });

    async function draw() {
      const id = ++drawId;
      const { title, body, classification, font, size } = form.elements;
      const values = { title: title.value, body: body.value, classification: classification ? classification.value || null : doc.classification, font: font.value, size: size.value };
      if (!doc) draft = values;
      const svgText = await letterOf({ ...doc, ...values });
      if (id === drawId) previewEl.innerHTML = svgText;
    }

    form.addEventListener("input", () => draw().catch(console.error));
    draw().catch((error) => { previewEl.textContent = `Could not draw the letterhead. ${error.message ?? "Try again."}`; });
    const editor = compose("section", "panel stack", element("h3", "block-heading", doc ? "EDIT LETTER" : "WRITE A NEW LETTER"), form);
    contentEl.replaceChildren(compose("div", "document-toolbar", indexButton()), compose("div", "split-layout badge-layout", previewEl, editor));
  }

  const openAssign = (doc) => openForm(doc.title, { submitLabel: "Save assignments", note: "Each place shows this one document. A place with no readable documents hides its DOCUMENTS tab.", fields: [{ name: "places", label: "Shown in", type: "checkboxes", value: doc.places ?? [], options: places }], run: (values) => change("document_assign", { p_id: doc.id, p_places: values.places, p_seen: doc.updated_at }, doc.id) });
  const openReclassify = (doc) => openForm(doc.title, reclassifyForm(getAccess(), type, doc, (args) => change("reclassify", args, doc.id)));
  const openRemove = (doc) => openForm(doc.title, removalForm(letters ? "letter" : "document", place, () => change("schoolhouse_document_remove", { p_id: doc.id, p_seen: doc.updated_at })));

  function letterDownload(doc) {
    const download = button("DOWNLOAD PNG", async () => {
      download.disabled = true;
      await letterOf(doc).then((svgText) => downloadPng(svgText, slugOf(doc.title) || "letter")).catch(console.error);
      download.disabled = false;
    });
    download.dataset.icon = "download";
    return download;
  }

  function drawDocument(doc) {
    closeDocument();
    openId = doc.id;
    if (!doc.letterhead) classify(rootEl, markOf(doc));
    const toolbar = element("div", "document-toolbar");
    toolbar.append(indexButton(), doc.letterhead ? letterDownload(doc) : markdownDownload(doc.body, slugOf(doc.title) || "document"), ...(canEdit(doc) ? [button("Edit", () => openEditor(doc)), placesOf(doc) && button("Assign", () => openAssign(doc)), button("Reclassify", () => openReclassify(doc)), button("Remove", () => openRemove(doc))].filter(Boolean) : []), element("span", "data-label", updatedLabel(doc)));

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
    const own = data.filter((doc) => Boolean(doc.letterhead) === letters && listed(doc));
    if (!notice && JSON.stringify(own) === JSON.stringify(documents)) return;
    documents = own;
    onLoad(documents, Boolean(notice));
    notice = "";
    if (composing) return;
    const doc = documents.find((entry) => entry.id === openId);
    if (doc) drawDocument(doc);
    else showCatalog();
  });

  return {
    count: () => documents.length,
    reset() {
      documents = [];
      draft = {};
      notice = LOADING;
      showCatalog();
    },
    showError(message) {
      notice = message;
      if (!composing) showCatalog();
    },
    show: showCatalog,
    open: (id) => { const doc = documents.find((entry) => entry.id === id); if (doc) openDocument(doc); },
    compose: (preset) => openComposer(null, preset),
    edit: (doc) => openEditor(doc),
    hide: closeDocument
  };
}

export function createPlacedDocuments({ rootEl, template, ...context }) {
  const place = rootEl.id.replace(/View$/, "");
  const sectionEl = template.content.firstElementChild.cloneNode(true);
  rootEl.append(sectionEl);
  const section = createDocumentsSection({ ...context, rootEl: sectionEl, canManage: () => false, listed: (doc) => doc.places?.includes(place) });
  return { ...section, el: sectionEl, item: { id: "documents", icon: "documents", label: "DOCUMENTS", capability: "documents.view" }, placed: () => section.count() > 0 };
}
