import { createRosterView } from "./ui/roster.js";

export function createRoster({ dialog, rpc, getAccess, personnel }) {
  const read = async () => (await rpc("roster")).filter((person) => person.kind === "ncfo" && person.active);

  function draw(rows) {
    const onChange = async () => view.setRows(await read());
    const view = createRosterView({ label: "Field office roster", columns: ["agent", "rank", "subnode", "flags"], rows, search: "Search agent, rank, NODE, or flag…", posts: () => getAccess().leadershipPosts, onOpen: (person) => void personnel.open(person.user_id, { onChange }), canOpen: (person) => personnel.canOpen(person.user_id) });
    return { blocks: [{ type: "content", content: view.el }] };
  }

  return { open: () => dialog.openWhen({ kicker: "NCFO // ROSTER", title: "Night City Field Office" }, read(), draw, "Could not load the roster") };
}
