import { createSectionSwitcher, shortCode } from "../../ui/navigation.js";
import { sectionsOf } from "../../ui/dom.js";
import { createBadgeSection } from "./badge-section.js";
import { createClassifications } from "./classifications.js";
import { createCorrespondence, createDocumentsSection } from "../academy/documents.js";
import { NODES } from "../../access.js";

const SECTIONS = [
  { id: "forms", icon: "requests", label: "FORMS", capability: "forms.use" },
  { id: "documents", icon: "documents", label: "DOCUMENTS", capability: "documents.view" },
  { id: "correspondence", icon: "requests", label: "CORRESPONDENCE", capability: "documents.view" },
  { id: "classifications", icon: "maintenance", label: "CLASSIFICATIONS", capability: "classifications.manage" },
  { id: "badges", icon: "badges", label: "BADGE CUSTOMIZER", capability: "badges.view" }
];
export function createCollator({ paperwork, rootEl, navEl, dialog, rpc, getAccess, can, clearance, text, affairs, lists, documents: feed }) {
  const sections = sectionsOf(rootEl);
  const forms = paperwork.mount(sections.forms, "collator", true);
  const letters = createCorrespondence({ rootEl: sections.correspondence, dialog, feed, rpc, getAccess, place: "COLLATOR", can, affairs, afterSave: affairs.load });
  const places = NODES.filter((node) => node.id !== "collator").map((node) => ({ value: node.id, label: `${shortCode(node.code)} ${node.title}` }));
  const documents = createDocumentsSection({ rootEl: sections.documents, dialog, feed, rpc, getAccess, place: "the Terminal", places, canManage: () => can("documents.manage") });
  feed.setEditor(documents.edit);
  const badges = createBadgeSection({ rootEl: sections.badges, canExport: () => can("badges.export"), text, getAccess });
  const classifications = createClassifications({ rootEl: sections.classifications, rpc, lists });
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can, clearance,
    onShow: (id) => {
      if (id !== "correspondence") letters.hide();
      if (id !== "documents") documents.hide();
      ({ forms: forms.show, badges: badges.show, correspondence: letters.show, documents: documents.show, classifications: classifications.render })[id]?.();
    }
  });

  return {
    load: async () => can("classifications.manage") && classifications.load(),
    reset() {
      forms.reset();
      letters.reset();
      documents.reset();
      badges.reset();
      classifications.reset();
      switcher.reset();
    },
    pending: switcher.pending,
    show: (id) => switcher.show(navEl, id),
    hide: () => { letters.hide(); documents.hide(); navEl.replaceChildren(); }
  };
}
