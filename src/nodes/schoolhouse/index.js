import { createSectionSwitcher } from "../../ui/navigation.js";
import { element, part, sectionsOf } from "../../ui/dom.js";
import { createBadgeSection } from "./badge-section.js";
import { createCodexSection } from "./codex.js";
import { createDocumentsSection } from "./documents.js";

const SECTIONS = [
  { id: "badges", icon: "badges", label: "BADGE CUSTOMIZER", capability: "badges.view" },
  { id: "codex", icon: "daemon", label: "DEEP DIVE CODEX", capability: "codex.view" },
  { id: "documents", icon: "documents", label: "DOCUMENTS", capability: "documents.view" },
  { id: "instruction", icon: "instruction", label: "PROBATIONARY AGENT INSTRUCTION", capability: "instruction.view" }
];

export function createSchoolhouseNode({ viewEl, subNavEl, badgeNavEl, dialog, getSupabaseClient, rpc, can, clearance, text }) {
  const sections = sectionsOf(viewEl);
  const badges = createBadgeSection({ rootEl: sections.badges, badgeNavEl, canExport: () => can("badges.export") });
  const documents = createDocumentsSection({ rootEl: sections.documents, dialog, getSupabaseClient, rpc, canManage: () => can("documents.manage"), clearance });
  const codex = createCodexSection({ rootEl: sections.codex, dialog, rpc, can, clearance, text });
  const controllers = { badges, codex, documents };
  const hide = () => Object.values(controllers).forEach((controller) => controller.hide());
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can, clearance,
    onShow: (id) => {
      hide();
      controllers[id]?.show();
    }
  });
  const showTopics = () => part(sections.instruction, "topics").replaceChildren(...text("schoolhouse.instruction.topics").split("\n").filter(Boolean).map((topic) => element("li", "note-title", topic)));

  return {
    load: () => {
      showTopics();
      return Promise.all([documents.load(), codex.load()]);
    },
    reset() {
      showTopics();
      badges.reset();
      codex.reset();
      documents.reset();
      switcher.reset();
    },
    showError: documents.showError,
    pending: switcher.pending,
    show: (id) => switcher.show(subNavEl, id),
    hide
  };
}
