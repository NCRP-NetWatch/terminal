import { createSectionSwitcher } from "../../ui/navigation.js";
import { element, part, sectionsOf } from "../../ui/dom.js";
import { SOP_ID, createSop } from "./sop.js";

const SECTIONS = [
  { id: "sop", icon: "codex", label: "STANDARD OPERATING PROCEDURES", capability: "documents.view" },
  { id: "instruction", icon: "instruction", label: "PROBATIONARY AGENT INSTRUCTION", capability: "instruction.view" }
];

export function createAcademyNode({ viewEl, subNavEl, getAccess, can, clearance, text, open, documents }) {
  const sections = sectionsOf(viewEl);
  const sop = createSop({ rootEl: sections.sop, getAccess, canManage: () => can("documents.manage"), onEdit: documents.edit, openNode: (id) => open(id) });
  documents.listen((docs) => sop.update(docs.find((doc) => doc.id === SOP_ID)));
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can, clearance,
    onShow: (id) => {
      sop.hide();
      if (id === "sop") sop.show();
    }
  });
  const showTopics = () => part(sections.instruction, "topics").replaceChildren(...text("academy.instruction.topics").split("\n").filter(Boolean).map((topic) => element("li", "note-title", topic)));

  return {
    load: async () => showTopics(),
    reset() {
      showTopics();
      sop.reset();
      switcher.reset();
    },
    pending: switcher.pending,
    show: (id) => switcher.show(subNavEl, id),
    hide: sop.hide,
    reveal: sop.reveal
  };
}
