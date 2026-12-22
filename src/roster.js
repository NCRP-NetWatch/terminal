import { createRosterView } from "./ui/roster.js";
import { postLabel } from "./access.js";
import { formatList } from "./rules/format.js";

export function createRoster({ dialog, rpc, getAccess }) {
  const show = (blocks, stats) => dialog.open({ kicker: "NCFO // ROSTER", title: "Night City Field Office", stats, blocks });
  const postOf = (person) => person.post ? getAccess().leadershipPosts.find((post) => post.key === person.post)?.label ?? "" : "";

  function render(rows) {
    const people = rows.filter((person) => person.kind === "ncfo" && person.active);
    const vacant = getAccess().leadershipPosts.filter((post) => post.seats).flatMap((post) => Array.from({ length: Math.max(0, post.seats - people.filter((person) => person.post === post.key).length) }, () => postLabel(post)));
    const view = createRosterView({ label: "Field office roster", columns: ["agent", "rank", "node", "subnode", "flags"], rows: people, filters: ["node"], search: true, postOf });
    show([{ type: "content", content: view.el }, ...(vacant.length ? [{ type: "facts", items: [{ label: "Vacant posts", value: formatList(vacant), wide: true }] }] : [])], [{ label: "Agents", value: String(people.length) }]);
  }

  async function open(buttonEl) {
    const access = getAccess();
    buttonEl.disabled = true;
    try {
      const rows = await rpc("roster");
      if (access === getAccess() && buttonEl.checkVisibility()) render(rows);
    } catch (error) {
      if (access === getAccess() && buttonEl.checkVisibility()) show([{ type: "facts", items: [{ label: "Could not load the roster", value: error.message, wide: true }] }]);
    } finally {
      buttonEl.disabled = false;
    }
  }

  return { open };
}
