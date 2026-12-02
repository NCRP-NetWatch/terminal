import { button, card, element, part } from "../../ui/dom.js";
import { unwrap } from "../../db.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { renderMarkdown } from "./markdown.js";

const updatedLabel = (doc) => doc.updated_at ? `Updated ${getWorldDateLabel(doc.updated_at)}` : "";

export function createDocumentsSection({ rootEl, getSupabaseClient }) {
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
    if (!documents.length) return contentEl.replaceChildren(element("p", "panel intro", "No documents recorded."));

    const catalog = element("div", "card-grid");
    catalog.append(...documents.map((doc) => card({
      label: updatedLabel(doc),
      title: doc.title,
      description: doc.description ?? "Official field office document",
      action: "OPEN DOCUMENT →",
      onClick: () => openDocument(doc)
    })));
    contentEl.replaceChildren(catalog);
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
    toolbar.append(button("← DOCUMENT INDEX", showCatalog), download, element("span", "data-label", updatedLabel(doc)));

    const article = element("article", "document-page");
    article.setAttribute("aria-label", doc.title);
    contentEl.replaceChildren(toolbar, article);

    if (typeof doc.body !== "string") return article.append(element("p", "document-error", "This document has no stored content."));

    activeDownloadUrl = URL.createObjectURL(new Blob([doc.body], { type: "text/markdown;charset=utf-8" }));
    download.href = activeDownloadUrl;
    article.append(renderMarkdown(doc.body));
    article.scrollIntoView({ block: "start" });
  }

  return {
    async load() {
      const id = ++loadId;
      const data = await unwrap(getSupabaseClient().from("schoolhouse_documents").select("id, title, description, body, updated_at").order("title", { ascending: true }));
      if (id === loadId) documents = data ?? [];
    },
    reset() {
      loadId += 1;
      documents = [];
    },
    showError: (message) => contentEl.replaceChildren(element("p", "document-error", message)),
    show: showCatalog,
    hide: clearDownloadUrl
  };
}
