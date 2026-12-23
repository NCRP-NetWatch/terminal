import { createRosterView } from "./ui/roster.js";

export function createRoster({ dialog, rpc, getAccess, personnel }) {
  const show = (block) => dialog.open({ kicker: "NCFO // ROSTER", title: "Night City Field Office", blocks: [block] });

  const render = (rows) => show({ type: "content", content: createRosterView({ label: "Field office roster", columns: ["agent", "rank", "subnode", "flags"], rows: rows.filter((person) => person.kind === "ncfo" && person.active), search: "Search agent, rank, NODE, or flag…", posts: () => getAccess().leadershipPosts, onOpen: (person) => void personnel.open(person.user_id), canOpen: (person) => personnel.canOpen(person.user_id) }).el });

  async function open(buttonEl) {
    const access = getAccess();
    buttonEl.disabled = true;
    try {
      const rows = await rpc("roster");
      if (access === getAccess() && buttonEl.checkVisibility()) render(rows);
    } catch (error) {
      if (access === getAccess() && buttonEl.checkVisibility()) show({ type: "facts", items: [{ label: "Could not load the roster", value: error.message, wide: true }] });
    } finally {
      buttonEl.disabled = false;
    }
  }

  return { open };
}
