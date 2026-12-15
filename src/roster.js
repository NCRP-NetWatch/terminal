import { NODES } from "./access.js";
import { getRankTone } from "./badges/badges.js";
import { formatList } from "./rules/format.js";

const KICKER = "NCFO // FIELD OFFICE ROSTER";
const TITLE = "Night City Field Office";

export function createRoster({ dialog, rpc }) {
  const show = (blocks, stats) => dialog.open({ kicker: KICKER, title: TITLE, stats, blocks });

  function render(roster) {
    const chiefs = NODES.filter((node) => !node.parent).map((node) => {
      const names = roster.filter((person) => person.chiefs.includes(node.title)).map((person) => person.agent_name);
      return { label: `${node.title} Chief`, value: names.length ? formatList(names) : undefined };
    });
    const ranks = [...Map.groupBy(roster.filter((person) => !person.chiefs.length), (person) => person.rank)];
    show([
      { type: "facts", heading: "NODE CHIEFS", items: chiefs },
      ...ranks.map(([rank, people]) => ({ type: "tags", heading: `${rank} (${people.length})`, tags: people.map((person) => ({ label: person.agent_name, tone: getRankTone(person.rank_key) })) }))
    ], [{ label: "Agents", value: String(roster.length) }]);
  }

  async function open(buttonEl) {
    buttonEl.disabled = true;
    try {
      render(await rpc("field_roster"));
    } catch (error) {
      show([{ type: "facts", items: [{ label: "Could not load the roster", value: error.message, wide: true }] }]);
    } finally {
      buttonEl.disabled = false;
    }
  }

  return { open };
}
