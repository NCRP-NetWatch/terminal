import { createSectionSwitcher } from "../../ui/navigation.js";
import { compose, element, part, sectionsOf } from "../../ui/dom.js";
import { prose } from "../../ui/markdown.js";
import { linkRefs } from "../../ui/refs.js";
import { SOP_ID } from "../../config.js";
import { createManuals } from "./manuals.js";
import { createSop } from "./sop.js";

const SECTIONS = [
  { id: "sop", icon: "codex", label: "STANDARD OPERATING PROCEDURES", capability: "documents.view" },
  { id: "manuals", icon: "documents", label: "TRAINING MANUALS", capability: "documents.view" },
  { id: "instruction", icon: "instruction", label: "PROBATIONARY AGENT INSTRUCTION", capability: "instruction.view" }
];

export function createAcademyNode({ viewEl, subNavEl, getAccess, can, clearance, text, open, documents, manuals: { feed, prepare, guideDialog }, images, dialog, rpc }) {
  const sections = sectionsOf(viewEl);
  const sop = createSop({ documents, rootEl: sections.sop, getAccess, canManage: () => can("command.override"), onEdit: documents.edit, openNode: (id) => open(id) });
  documents.listen((docs) => sop.update(docs.find((doc) => doc.id === SOP_ID)));
  const manuals = createManuals({ feed, prepare, guideDialog, images, rootEl: sections.manuals, dialog, rpc, getAccess, text, open });
  const readers = { sop, manuals };
  const hide = () => Object.values(readers).forEach((reader) => reader.hide());
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can, clearance,
    onShow: (id) => {
      hide();
      readers[id]?.show();
    }
  });
  const modulesOf = (source) => source.includes("## ") ? source.split(/^## /m).filter((chunk) => chunk.trim()).map((chunk) => chunk.split("\n")) : source.split("\n").filter(Boolean).map((title) => [title]);
  const moduleItem = ([title, ...body]) => {
    const content = body.join("\n").trim();
    return compose("li", "panel stack", element("h3", "note-title", title.trim()), content && prose(content));
  };
  function showTopics() {
    const listEl = part(sections.instruction, "topics");
    listEl.replaceChildren(...modulesOf(text("academy.instruction.topics")).map(moduleItem));
    if (can("documents.view")) linkRefs(listEl);
  }

  return {
    get section() { return switcher.active; },
    load: async (section) => section === "manuals" ? manuals.load() : showTopics(),
    reset() {
      showTopics();
      sop.reset();
      manuals.reset();
      switcher.reset();
    },
    pending: switcher.pending,
    show: (id) => switcher.show(subNavEl, id),
    hide,
    popup: sop.popup,
    guide: manuals.guide
  };
}
