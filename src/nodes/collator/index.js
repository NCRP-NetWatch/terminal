import { createSectionSwitcher, shortCode } from "../../ui/navigation.js";
import { sectionsOf } from "../../ui/dom.js";
import { createBadgeSection } from "./badge-section.js";
import { createDocumentsSection } from "./documents.js";
import { OPEN_NODES } from "../../access.js";

const SECTIONS = [
  { id: "forms", icon: "requests", label: "FORMS", capability: "forms.use" },
  { id: "documents", icon: "documents", label: "DOCUMENTS", capability: "documents.view", starts: [["Add document", "documents.manage", "add"]] },
  { id: "correspondence", icon: "requests", label: "CORRESPONDENCE", capability: "documents.view", starts: [["Write letter", "letters.write", "add"]] },
  { id: "badges", icon: "badges", label: "BADGE CUSTOMIZER", capability: "badges.view" }
];
export function createCollator({ paperwork, rootEl, navEl, dialog, rpc, getAccess, can, clearance, text, letters, documents: feed }) {
  const sections = sectionsOf(rootEl);
  const forms = paperwork.mount(sections.forms, "collator", true);
  const places = OPEN_NODES.map((node) => ({ value: node.id, label: `${shortCode(node.code)} ${node.title}` }));
  const documents = createDocumentsSection({ rootEl: sections.documents, dialog, feed, rpc, getAccess, place: "the Terminal", places, canManage: () => can("documents.manage") });
  feed.setEditor(documents.edit);
  const badges = createBadgeSection({ rootEl: sections.badges, canExport: () => can("badges.export"), getAccess });
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can, clearance,
    onShow: (id) => ({ forms: forms.show, badges: badges.show, correspondence: () => letters.show(sections.correspondence) })[id]?.()
  });

  return {
    reset() {
      forms.reset();
      documents.reset();
      badges.reset();
      switcher.reset();
    },
    pending: switcher.pending,
    pages: switcher.pages,
    path: () => [switcher.active],
    openDocument: documents.open,
    show: (id) => switcher.show(navEl, id),
    hide: () => navEl.replaceChildren()
  };
}
