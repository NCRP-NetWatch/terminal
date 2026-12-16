import { NODES } from "./access.js";
import { getRankTone } from "./badges/badges.js";
import { getWorldDateLabel } from "./rules/dates.js";
import { tagList } from "./ui/dom.js";

const KICKER = "NCFO // FIELD OFFICE ROSTER";
const TITLE = "Night City Field Office";

export function createRoster({ dialog, rpc, getAccess }) {
  const show = (blocks, stats) => dialog.open({ kicker: KICKER, title: TITLE, stats, blocks });
  const nameTag = (person, prefix) => ({ label: prefix ? `${prefix} · ${person.agent_name}` : person.agent_name, tone: getRankTone(person.rank_key) });

  function render(roster) {
    const { leadershipPosts: posts, ncfoRanks } = getAccess();
    const hasPosts = (node) => posts.some((post) => post.node === node.id);
    const holders = (post) => roster.filter((person) => person.post === post.key);
    const seats = (post) => post.seats ? Array.from({ length: post.seats }, (_, index) => holders(post)[index]).map((person) => person ? nameTag(person, post.label) : { label: `${post.label} · Vacant`, tone: "neutral" }) : holders(post).map((person) => nameTag(person, post.label));
    const leadership = NODES.filter(hasPosts).map((node) => ({
      term: [node, ...NODES.filter((sub) => sub.parent === node.id && !hasPosts(sub))].map((member) => `${member.parent ? "SUB" : ""}${member.label}`).join(" · "),
      description: tagList(posts.filter((post) => post.node === node.id).flatMap(seats))
    }));
    const seated = posts.filter((post) => post.seats);
    const filled = seated.reduce((total, post) => total + Math.min(post.seats, holders(post).length), 0);
    const field = roster.filter((person) => !posts.some((post) => post.key === person.post));
    show([
      { type: "readout", heading: "Leadership", className: "readout readout-stack", items: leadership },
      ...ncfoRanks.toReversed().map((rank) => ({ type: "tags", heading: `${rank}(s)`, emptyText: "None", tags: field.filter((person) => person.rank === rank).map((person) => nameTag(person)) }))
    ], [{ label: "Agents", value: String(roster.length) }, { label: "Seats filled", value: `${filled} / ${seated.reduce((total, post) => total + post.seats, 0)}` }, { label: "As of", value: getWorldDateLabel(new Date().toISOString()) }]);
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
