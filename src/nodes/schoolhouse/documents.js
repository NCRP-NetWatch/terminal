import { button, card, classify, compose, element, marking, part } from "../../ui/dom.js";
import { removalForm } from "../../ui/forms.js";
import { RELOAD_FAILED, reloadIfRefused, reloaded, unwrap } from "../../db.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { slugOf } from "../../rules/format.js";
import { renderMarkdown } from "./markdown.js";

const READERS = [{ value: "", label: "Everyone with SCHOOLHOUSE access" }, { value: "documents.command", label: "COMMAND flag holders only" }];
const LOADING = "Loading documents…";
const updatedLabel = (doc) => `Updated ${getWorldDateLabel(doc.updated_at)}`;

export function createDocumentsSection({ rootEl, dialog, getSupabaseClient, rpc, canManage, clearance }) {
  const contentEl = part(rootEl, "documents");
  let documents = [];
  let notice = LOADING;
  let openId;
  let activeDownloadUrl;
  let loadId = 0;

  const markOf = (doc) => clearance(doc.required_capability);

  function closeDocument() {
    classify(rootEl, null);
    if (activeDownloadUrl) URL.revokeObjectURL(activeDownloadUrl);
    activeDownloadUrl = undefined;
    openId = undefined;
  }

  function showCatalog() {
    closeDocument();
    const tools = canManage() ? [compose("div", "document-toolbar", button("Add document", () => openEditor(), "button-primary"))] : [];
    if (!documents.length) return contentEl.replaceChildren(...tools, element("p", "panel intro", notice || "No documents recorded."));

    const catalog = element("div", "card-grid");
    catalog.append(...documents.map((doc) => card({
      label: markOf(doc) ? compose("span", "", marking(markOf(doc)), " ", updatedLabel(doc)) : updatedLabel(doc),
      title: doc.title,
      description: doc.description ?? "Official field office document",
      action: "OPEN DOCUMENT →",
      onClick: () => openDocument(doc)
    })));
    contentEl.replaceChildren(...tools, catalog);
  }

  async function change(name, args) {
    const saved = await rpc(name, args).catch(reloadIfRefused(load));
    if (!await reloaded(load)) return RELOAD_FAILED;
    dialog.close();
    const doc = documents.find((entry) => entry.id === saved);
    if (doc) openDocument(doc);
    else showCatalog();
  }

  function openForm(title, form) {
    dialog.open({ kicker: "SCHOOLHOUSE // ARCHIVE", title, blocks: [{ type: "form", ...form }] });
  }

  function openEditor(doc) {
    openForm(doc ? doc.title : "Add document", {
      submitLabel: doc ? "Save document" : "Add document",
      note: "Write the document in Markdown. The version it replaces is kept in the database.",
      fields: [
        { name: "title", label: "Title", maxLength: 120, value: doc?.title ?? "", required: true, wide: true },
        { name: "description", label: "Card description", maxLength: 200, value: doc?.description ?? "", wide: true },
        { name: "readers", label: "Readers", type: "select", value: doc?.required_capability ?? "", options: READERS, wide: true },
        { name: "body", label: "Document", type: "textarea", rows: 13, value: doc?.body ?? "", required: true }
      ],
      onSubmit: ({ title, description, readers, body }) => change("schoolhouse_document_save", { p_id: doc?.id ?? null, p_title: title, p_description: description, p_body: body, p_required_capability: readers, p_seen: doc?.updated_at ?? null })
    });
  }

  const openRemove = (doc) => openForm(doc.title, removalForm("document", "SCHOOLHOUSE", () => change("schoolhouse_document_remove", { p_id: doc.id, p_seen: doc.updated_at })));

  function drawDocument(doc) {
    closeDocument();
    openId = doc.id;
    classify(rootEl, markOf(doc));
    activeDownloadUrl = URL.createObjectURL(new Blob([doc.body], { type: "text/markdown;charset=utf-8" }));
    const download = element("a", "document-download", "DOWNLOAD DOCUMENT");
    download.dataset.icon = "download";
    download.download = `${slugOf(doc.title) || "document"}.md`;
    download.href = activeDownloadUrl;

    const toolbar = element("div", "document-toolbar");
    toolbar.append(button("← DOCUMENT INDEX", showCatalog), download, ...(canManage() ? [button("Edit", () => openEditor(doc)), button("Remove", () => openRemove(doc))] : []), element("span", "data-label", updatedLabel(doc)));

    const article = element("article", "document-page");
    article.setAttribute("aria-label", doc.title);
    article.append(renderMarkdown(doc.body));
    contentEl.replaceChildren(toolbar, article);
    return article;
  }

  const openDocument = (doc) => drawDocument(doc).scrollIntoView({ block: "start" });

  async function load() {
    const id = ++loadId;
    const data = await unwrap(getSupabaseClient().from("schoolhouse_documents").select("id, title, description, body, required_capability, updated_at").order("title", { ascending: true }));
    if (id !== loadId || (!notice && JSON.stringify(data) === JSON.stringify(documents))) return;
    documents = data;
    notice = "";
    const doc = documents.find((entry) => entry.id === openId);
    if (doc) drawDocument(doc);
    else showCatalog();
  }

  return {
    load,
    reset() {
      loadId += 1;
      documents = [];
      notice = LOADING;
      showCatalog();
    },
    showError(message) {
      notice = message;
      showCatalog();
    },
    show: showCatalog,
    hide: closeDocument
  };
}
