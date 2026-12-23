import { noticeBlock } from "./ui/dialog.js";
import { createRosterView } from "./ui/roster.js";

export function createRoster({ dialog, rpc, getAccess, personnel }) {
  const show = (block) => dialog.open({ kicker: "NCFO // ROSTER", title: "Night City Field Office", blocks: [block] });
  const read = async () => (await rpc("roster")).filter((person) => person.kind === "ncfo" && person.active);

  function render(rows) {
    const onChange = async () => view.setRows(await read());
    const view = createRosterView({ label: "Field office roster", columns: ["agent", "rank", "subnode", "flags"], rows, search: "Search agent, rank, NODE, or flag…", posts: () => getAccess().leadershipPosts, onOpen: (person) => void personnel.open(person.user_id, { onChange }), canOpen: (person) => personnel.canOpen(person.user_id) });
    show({ type: "content", content: view.el });
  }

  async function open(buttonEl) {
    const access = getAccess();
    buttonEl.disabled = true;
    try {
      const rows = await read();
      if (access === getAccess() && buttonEl.checkVisibility()) render(rows);
    } catch (error) {
      if (access === getAccess() && buttonEl.checkVisibility()) show(noticeBlock("Could not load the roster", error.message));
    } finally {
      buttonEl.disabled = false;
    }
  }

  return { open };
}
