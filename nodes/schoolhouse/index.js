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
  const content = viewEl.querySelector("[data-schoolhouse-content]");

  return {
    show() {
      viewEl.hidden = false;
      if (content.childElementCount) return;
      const list = element("ul");
      list.append(...TOPICS.map((topic) => element("li", "", topic)));
      content.append(element("h2", "kicker", "PROBATIONARY AGENT INSTRUCTION"), list);
    },
    hide() {
      viewEl.hidden = true;
    }
  };
}
