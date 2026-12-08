import { createSectionSwitcher } from "../../ui/navigation.js";
import { element, part, sectionsOf } from "../../ui/dom.js";
import { createBadgeSection } from "./badge-section.js";
import { createDocumentsSection } from "./documents.js";

const SECTIONS = [
  { id: "badges", icon: "badges", label: "BADGE CUSTOMIZER", capability: "badges.view" },
  { id: "documents", icon: "documents", label: "DOCUMENTS", capability: "documents.view", stat: "On record" },
  { id: "instruction", icon: "instruction", label: "PROBATIONARY AGENT INSTRUCTION", capability: "instruction.view", stat: "Topics" }
];

const TOPICS = [
  "Command structure",
  "Monitoring alerts",
  "Bloodhound execution",
  "Watchtower logging",
  "Sanctions",
  "Force classifications",
  "Node security",
  "Blackwall and AI directives"
];

export function createSchoolhouseNode({ viewEl, subNavEl, badgeNavEl, dialog, getSupabaseClient, rpc, can }) {
  const sections = sectionsOf(viewEl);
  const badges = createBadgeSection({ rootEl: sections.badges, badgeNavEl, canExport: () => can("badges.export") });
  const documents = createDocumentsSection({ rootEl: sections.documents, dialog, getSupabaseClient, rpc, canManage: () => can("documents.manage") });
  const controllers = { badges, documents };
  const hide = () => Object.values(controllers).forEach((controller) => controller.hide());
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can,
    getStats: (id) => id === "documents" ? documents.stats() : [["Topics", TOPICS.length]],
    onShow: (id) => {
      hide();
      controllers[id]?.show();
    }
  });
  part(sections.instruction, "topics").replaceChildren(...TOPICS.map((topic) => element("li", "note-title", topic)));

  return {
    load: documents.load,
    reset() {
      badges.reset();
      documents.reset();
      switcher.reset();
    },
    showError: documents.showError,
    floors: switcher.floors,
    show: (id) => switcher.show(subNavEl, id),
    hide
  };
}
