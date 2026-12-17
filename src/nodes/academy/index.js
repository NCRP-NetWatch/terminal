import { createSectionSwitcher } from "../../ui/navigation.js";
import { element, part, sectionsOf } from "../../ui/dom.js";
import { createDocumentsSection } from "./documents.js";
import { SOP_ID, createSop } from "./sop.js";

const SECTIONS = [
  { id: "sop", icon: "codex", label: "STANDARD OPERATING PROCEDURES", capability: "documents.view" },
  { id: "instruction", icon: "instruction", label: "PROBATIONARY AGENT INSTRUCTION", capability: "instruction.view" },
  { id: "documents", icon: "documents", label: "DOCUMENTS", capability: "documents.view" }
];

export function createAcademyNode({ viewEl, subNavEl, dialog, getSupabaseClient, rpc, getAccess, can, clearance, text, open }) {
  const sections = sectionsOf(viewEl);
  let documents;
  const sop = createSop({ rootEl: sections.sop, getAccess, canManage: () => can("documents.manage"), onEdit: (doc) => documents.edit(doc), openNode: (id) => open(id) });
  documents = createDocumentsSection({ rootEl: sections.documents, dialog, getSupabaseClient, rpc, canManage: () => can("documents.manage"), getAccess, listed: (doc) => doc.id !== SOP_ID, onRead: (docs) => sop.update(docs.find((doc) => doc.id === SOP_ID)) });
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can, clearance,
    onShow: (id) => {
      documents.hide();
      sop.hide();
      if (id === "documents") documents.show();
      if (id === "sop") sop.show();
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
      sop.reset();
      switcher.reset();
    },
    showError: documents.showError,
    pending: switcher.pending,
    show: (id) => switcher.show(subNavEl, id),
    hide: () => {
      documents.hide();
      sop.hide();
    },
    reveal: sop.reveal
  };
}
