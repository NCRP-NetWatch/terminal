import { element } from "../dom.js";

const TOPICS = [
  "Command structure",
  "Monitoring alerts",
  "Bloodhound execution",
  "WATCHTOWER logging",
  "Trace-history sanctions",
  "Force classifications",
  "NODE security",
  "Blackwall and AI directives"
];

export function createSchoolhouseNode({ viewEl }) {
  const list = viewEl.querySelector("[data-schoolhouse-content]");

  return {
    show() {
      viewEl.hidden = false;
      if (!list.childElementCount) list.append(...TOPICS.map((topic) => element("li", "note-title", topic)));
    },
    hide() {
      viewEl.hidden = true;
    }
  };
}
