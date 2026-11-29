import { renderNavButtons } from "../navigation.js";
import { button, card, element } from "../dom.js";
import { renderMarkdown } from "./markdown.js";

const SECTIONS = [
  { id: "badges", label: "BADGES" },
  { id: "documents", label: "DOCUMENTS" }
];

export function createLibraryNode({ viewEl, documentsEl, contentEl, subNavEl, badges }) {
  let documents = [];
  let activeDownloadUrl;
  let activeSection = "documents";

  function clearDownloadUrl() {
    if (!activeDownloadUrl) return;
    URL.revokeObjectURL(activeDownloadUrl);
    activeDownloadUrl = undefined;
  }

  function showSection(sectionId) {
    activeSection = sectionId;
    const showBadges = sectionId === "badges";
    documentsEl.hidden = showBadges;
    if (showBadges) {
      badges.show();
    } else {
      badges.hide();
      showCatalog();
    }
  }

  function showCatalog() {
    clearDownloadUrl();
    if (!documents.length) {
      contentEl.replaceChildren(element("p", "panel intro", "No documents are available in the Library."));
      return;
    }

    const catalog = element("div", "card-grid");
    catalog.append(...documents.map((doc) => card({
      title: doc.title,
      description: doc.description ?? "Official field office document",
      action: "OPEN DOCUMENT →",
      onClick: () => openDocument(doc)
    })));
    contentEl.replaceChildren(catalog);
  }

  function openDocument(doc) {
    clearDownloadUrl();

    const download = element("a", "library-download", "DOWNLOAD DOCUMENT");
    const filename = String(doc.title || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "library-document";
    download.download = `${filename}.md`;

    const toolbar = element("div", "library-toolbar");
    toolbar.append(button("← LIBRARY INDEX", showCatalog), download);

    const article = element("article", "library-document");
    article.setAttribute("aria-label", doc.title);
    contentEl.replaceChildren(toolbar, article);

    if (typeof doc.body !== "string") {
      article.append(element("p", "library-error", "This document has no stored content."));
      return;
    }

    activeDownloadUrl = URL.createObjectURL(new Blob([doc.body], { type: "text/markdown;charset=utf-8" }));
    download.href = activeDownloadUrl;
    article.append(renderMarkdown(doc.body));
    article.scrollIntoView({ block: "start" });
  }

  return {
    setDocuments(data) {
      documents = Array.isArray(data) ? data : [];
    },
    showError(message) {
      contentEl.replaceChildren(element("p", "library-error", message));
    },
    show() {
      viewEl.hidden = false;
      renderNavButtons(subNavEl, SECTIONS, { activeId: activeSection, onSelect: showSection });
      showSection(activeSection);
    },
    hide() {
      clearDownloadUrl();
      badges.hide();
      viewEl.hidden = true;
    }
  };
}
