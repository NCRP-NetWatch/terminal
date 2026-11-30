import { element, part } from "../../ui/dom.js";

const TOPICS = [
  "Command structure",
  "Monitoring alerts",
  "Bloodhound execution",
  "Watchtower logging",
  "Trace-history sanctions",
  "Force classifications",
  "Node security",
  "Blackwall and AI directives"
];

export function createSchoolhouseNode({ viewEl }) {
  part(viewEl, "topics").replaceChildren(...TOPICS.map((topic) => element("li", "note-title", topic)));
  return {};
}
