import { createSectionSwitcher } from "../../ui/navigation.js";
import { button, card, element, part, sectionsOf } from "../../ui/dom.js";
import { unwrap } from "../../db.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { loadBadgeEntries } from "../../badges/badges.js";
import { createBadgeSection } from "./badge-section.js";
import { createArmorySection } from "./armory-section.js";
import { renderMarkdown } from "./markdown.js";

const SECTIONS = [
  { id: "badges", icon: "badges", label: "BADGE CUSTOMIZER" },
  { id: "documents", icon: "documents", label: "DOCUMENTS" },
  { id: "armory", icon: "armory", label: "ARMORY", capability: "armory.view" }
];

export function createLibraryNode({ viewEl, subNavEl, badgeNavEl, dialog, getSupabaseClient, getAccess, can }) {
  const sections = sectionsOf(viewEl);
  const contentEl = part(viewEl, "documents");
  const badges = createBadgeSection({ viewEl: sections.badges, badgeNavEl, canExport: () => can("library.badge_export") });
  const armory = createArmorySection({ rootEl: sections.armory, dialog, getSupabaseClient, getAccess, canManage: () => can("armory.manage") });
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can,
    onShow: (id) => {
      if (id === "badges") return badges.show();
      badges.hide();
      if (id === "armory") return armory.show();
      showCatalog();
    }
  });
  let documents = [];
  let activeDownloadUrl;
  let loadId = 0;

  const updatedLabel = (doc) => doc.updated_at ? `Updated ${getWorldDateLabel(doc.updated_at)}` : "";

  function clearDownloadUrl() {
    if (activeDownloadUrl) URL.revokeObjectURL(activeDownloadUrl);
    activeDownloadUrl = undefined;
  }

  function showCatalog() {
    clearDownloadUrl();
    if (!documents.length) return contentEl.replaceChildren(element("p", "panel intro", "No documents are available in the Library."));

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

    const download = element("a", "library-download", "DOWNLOAD DOCUMENT");
    download.dataset.icon = "download";
    const filename = String(doc.title || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "library-document";
    download.download = `${filename}.md`;

    const toolbar = element("div", "library-toolbar");
    toolbar.append(button("← LIBRARY INDEX", showCatalog), download, element("span", "data-label", updatedLabel(doc)));

    const article = element("article", "library-document");
    article.setAttribute("aria-label", doc.title);
    contentEl.replaceChildren(toolbar, article);

    if (typeof doc.body !== "string") return article.append(element("p", "library-error", "This document has no stored content."));

    activeDownloadUrl = URL.createObjectURL(new Blob([doc.body], { type: "text/markdown;charset=utf-8" }));
    download.href = activeDownloadUrl;
    article.append(renderMarkdown(doc.body));
    article.scrollIntoView({ block: "start" });
  }

  return {
    async load() {
      const id = ++loadId;
      const [data, badgeEntries, armoryData] = await Promise.all([
        unwrap(getSupabaseClient().from("library_documents").select("id, title, description, body, updated_at").order("title", { ascending: true })),
        loadBadgeEntries(),
        can("armory.view") ? armory.fetchData() : null
      ]);
      if (id !== loadId) return;
      documents = data ?? [];
      badges.setData(badgeEntries);
      armory.setData(armoryData);
    },
    reset() {
      loadId += 1;
      documents = [];
      badges.setData([]);
      armory.reset();
      switcher.reset();
    },
    showError: (message) => contentEl.replaceChildren(element("p", "library-error", message)),
    show: () => switcher.show(subNavEl),
    hide() {
      clearDownloadUrl();
      badges.hide();
    }
  };
}
