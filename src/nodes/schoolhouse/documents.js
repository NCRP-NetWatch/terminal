import { button, card, compose, element, part } from "../../ui/dom.js";
import { reloadIfRefused, unwrap } from "../../db.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { renderMarkdown } from "./markdown.js";

const READERS = [{ value: "", label: "Everyone with SCHOOLHOUSE access" }, { value: "documents.command", label: "COMMAND flag holders only" }];
const updatedLabel = (doc) => doc.updated_at ? `Updated ${getWorldDateLabel(doc.updated_at)}` : "";

export function createDocumentsSection({ rootEl, dialog, getSupabaseClient, canManage }) {
  const contentEl = part(rootEl, "documents");
  let documents = [];
  let activeDownloadUrl;
  let loadId = 0;

  function clearDownloadUrl() {
    if (activeDownloadUrl) URL.revokeObjectURL(activeDownloadUrl);
    activeDownloadUrl = undefined;
  }

  function showCatalog() {
    clearDownloadUrl();
    const tools = canManage() ? [compose("div", "document-toolbar", button("Add document", () => openEditor(), "button-primary"))] : [];
    if (!documents.length) return contentEl.replaceChildren(...tools, element("p", "panel intro", "No documents recorded."));

    const catalog = element("div", "card-grid");
    catalog.append(...documents.map((doc) => card({
      label: [updatedLabel(doc), doc.required_capability && "COMMAND only"].filter(Boolean).join(" · "),
      title: doc.title,
      description: doc.description ?? "Official field office document",
      action: "OPEN DOCUMENT →",
      onClick: () => openDocument(doc)
    })));
    contentEl.replaceChildren(...tools, catalog);
  }

  async function change(name, args, id) {
    const saved = await unwrap(getSupabaseClient().rpc(name, args)).catch(reloadIfRefused(load));
    await load();
    dialog.close();
    const doc = documents.find((entry) => entry.id === (id ?? saved));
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
      onSubmit: ({ title, description, readers, body }) => change("schoolhouse_document_save", { p_id: doc?.id ?? null, p_title: title, p_description: description, p_body: body, p_required_capability: readers, p_seen: doc?.updated_at ?? null }, doc?.id)
    });
  }

  function openRemove(doc) {
    openForm(doc.title, {
      submitLabel: "Remove document",
      note: "Remove this document from SCHOOLHOUSE? A copy stays in the database.",
      fields: [],
      onSubmit: () => change("schoolhouse_document_remove", { p_id: doc.id, p_seen: doc.updated_at }, doc.id)
    });
  }

  function openDocument(doc) {
    clearDownloadUrl();

    const download = element("a", "document-download", "DOWNLOAD DOCUMENT");
    download.dataset.icon = "download";
    const filename = String(doc.title || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "document";
    download.download = `${filename}.md`;

    const toolbar = element("div", "document-toolbar");
    toolbar.append(button("← DOCUMENT INDEX", showCatalog), download, ...(canManage() ? [button("Edit", () => openEditor(doc)), button("Remove", () => openRemove(doc))] : []), element("span", "data-label", updatedLabel(doc)));

    const article = element("article", "document-page");
    article.setAttribute("aria-label", doc.title);
    contentEl.replaceChildren(toolbar, article);

    if (typeof doc.body !== "string") return article.append(element("p", "document-error", "This document has no stored content."));

    activeDownloadUrl = URL.createObjectURL(new Blob([doc.body], { type: "text/markdown;charset=utf-8" }));
    download.href = activeDownloadUrl;
    article.append(renderMarkdown(doc.body));
    article.scrollIntoView({ block: "start" });
  }

  async function load() {
    const id = ++loadId;
    const data = await unwrap(getSupabaseClient().from("schoolhouse_documents").select("id, title, description, body, required_capability, updated_at").order("title", { ascending: true }));
    if (id === loadId) documents = data ?? [];
  }

  return {
    load,
    reset() {
      loadId += 1;
      documents = [];
    },
    stats: () => [["On record", documents.length]],
    showError: (message) => contentEl.replaceChildren(element("p", "document-error", message)),
    show: showCatalog,
    hide: clearDownloadUrl
  };
}
