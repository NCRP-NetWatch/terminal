import { NODES } from "./access.js";
import { cell, compose, element, fillGroups, headRow, noteRow, rowGroup } from "./ui/dom.js";
import { plural } from "./rules/format.js";

export function createRoster({ dialog, rpc, getAccess }) {
  const show = (blocks, stats) => dialog.open({ kicker: "NCFO // ROSTER", title: "Night City Field Office", stats, blocks });
  const name = (person) => person?.agent_name ?? element("span", "data-label", "Vacant");
  const group = (label, icon, rows, count, columns = 2) => rowGroup({ label, icon, count: plural(count, "agent"), columns }, rows.length ? rows : [noteRow("None", columns)]);
  const ledger = (heading, head, groups) => {
    const table = compose("table", "", compose("thead", "", headRow(head)));
    fillGroups(table, groups, "No agents on file.");
    return compose("section", "stack", element("h3", "block-heading", heading), compose("div", "table-wrap", table));
  };

  function render(roster) {
    const { leadershipPosts: posts, ncfoRanks } = getAccess();
    const hasPosts = (node) => posts.some((post) => post.node === node.id);
    const holders = (post) => roster.filter((person) => person.post === post.key);
    const seats = (post) => post.seats ? Array.from({ length: post.seats }, (_, index) => holders(post)[index]) : holders(post);
    const ranks = ncfoRanks.toReversed().map((rank) => {
      const people = roster.filter((person) => person.rank === rank);
      return group(rank, undefined, people.map((person) => compose("tr", "", cell(name(person)))), people.length, 1);
    });
    const leadership = NODES.filter(hasPosts).map((node) => {
      const nodePosts = posts.filter((post) => post.node === node.id);
      const label = [node, ...NODES.filter((sub) => sub.parent === node.id && !hasPosts(sub))].map((member) => `${member.parent ? "SUB" : ""}${member.label}`).join("; ");
      return group(label, node.icon, nodePosts.flatMap((post) => seats(post).map((person) => compose("tr", "", cell(post.label), cell(name(person))))), nodePosts.reduce((total, post) => total + holders(post).length, 0));
    });
    const seated = posts.filter((post) => post.seats);
    const filled = seated.reduce((total, post) => total + Math.min(post.seats, holders(post).length), 0);
    show([{ type: "content", content: compose("div", "split-layout roster-split", ledger("Agents", ["Agent"], ranks), ledger("Leadership", ["Post", "Agent"], leadership)) }], [{ label: "Agents", value: String(roster.length) }, { label: "Seats filled", value: `${filled} / ${seated.reduce((total, post) => total + post.seats, 0)}` }]);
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
