import { createSectionSwitcher } from "../../ui/navigation.js";
import { element, part, sectionsOf } from "../../ui/dom.js";
import { createDocumentsSection } from "./documents.js";

const SECTIONS = [
  { id: "documents", icon: "documents", label: "DOCUMENTS", capability: "documents.view" },
  { id: "instruction", icon: "instruction", label: "PROBATIONARY AGENT INSTRUCTION", capability: "instruction.view" }
];

export function createAcademyNode({ viewEl, subNavEl, dialog, getSupabaseClient, rpc, getAccess, can, clearance, text }) {
  const sections = sectionsOf(viewEl);
  const documents = createDocumentsSection({ rootEl: sections.documents, dialog, getSupabaseClient, rpc, canManage: () => can("documents.manage"), clearance, getAccess });
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can, clearance,
    onShow: (id) => {
      documents.hide();
      if (id === "documents") documents.show();
    }
  });
  const showTopics = () => part(sections.instruction, "topics").replaceChildren(...text("academy.instruction.topics").split("\n").filter(Boolean).map((topic) => element("li", "note-title", topic)));

  return {
    load: () => {
      showTopics();
      return documents.load();
    },
    reset() {
      showTopics();
      documents.reset();
      switcher.reset();
    },
    showError: documents.showError,
    pending: switcher.pending,
    show: (id) => switcher.show(subNavEl, id),
    hide: documents.hide
  };
}
