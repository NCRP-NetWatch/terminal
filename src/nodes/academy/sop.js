import { button } from "../../ui/dom.js";
import { createManual } from "../../ui/manual.js";
import { markdownDownload } from "../../ui/markdown.js";

export const createSop = ({ documents, rootEl, getAccess, canManage, onEdit, openNode }) => createManual({
  rootEl,
  key: "sop",
  title: "Standard Operating Procedures",
  short: "SOP",
  missing: "The Standard Operating Procedures are not on file.",
  getAccess,
  openNode,
  clearanceOf: (doc) => getAccess().classification(doc.classification),
  tools: (doc) => [
    markdownDownload(() => documents.source(doc, getAccess()), "standard-operating-procedures"),
    canManage() && button("Edit", () => onEdit(doc))
  ]
});
