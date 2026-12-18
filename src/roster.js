import { NODES } from "./access.js";
import { cell, compose, element, fillGroups, headRow, noteRow, rowGroup } from "./ui/dom.js";
import { shortCode } from "./ui/navigation.js";
import { personLabel, plural } from "./rules/format.js";

export function createRoster({ dialog, rpc, getAccess }) {
  const show = (blocks, stats) => dialog.open({ kicker: "NCFO // ROSTER", title: "Night City Field Office", stats, blocks });
  const name = (person) => person ? personLabel(person.agent_name) : element("span", "data-label", "Vacant");
  const nodeName = (nodes) => compose("span", "", ...nodes.flatMap((node, index) => [index ? " · " : "",element("small", "nav-code", `${shortCode(node.code)} `), node.title]));
  const group = (label, icon, rows, count, columns) => rowGroup({ label, icon, count: plural(count, "agent"), columns }, rows.length ? rows : [noteRow("None", columns)]);
  const ledger = (heading, head, groups) => {
    const table = compose("table", "ledger", compose("thead", "", headRow(head)));
    fillGroups(table, groups, "No agents on file.");
    return compose("section", "stack", element("h3", "block-heading", heading), compose("div", "table-wrap", table));
  };

  function render(roster) {
    const { leadershipPosts: posts, ncfoRanks } = getAccess();
    const hasPosts = (node) => posts.some((post) => post.node === node.id);
    const holders = (post) => roster.filter((person) => person.post === post.key);
    const seats = (post) => post.seats ? Array.from({ length: post.seats }, (_, index) => holders(post)[index]) : holders(post);
    const leadership = NODES.filter(hasPosts).map((node) => {
      const nodePosts = posts.filter((post) => post.node === node.id);
      const label = nodeName([node, ...NODES.filter((sub) => sub.parent === node.id && !hasPosts(sub))]);
      return group(label, node.icon, nodePosts.flatMap((post) => seats(post).map((person) => compose("tr", "", cell(post.label), cell(name(person))))), nodePosts.reduce((total, post) => total + holders(post).length, 0), 2);
    });
    const ranks = [...ncfoRanks.toReversed(), "Unsorted"].map((rank) => {
      const people = roster.filter((person) => rank === "Unsorted" ? person.post === "unsorted" : person.post !== "unsorted" && person.rank === rank);
      return group(rank, undefined, people.map((person) => compose("tr", "", cell(rank === "Unsorted" ? personLabel(person.agent_name) + " · " + person.rank : name(person)))), people.length, 1);
    });
    show([{ type: "content", content: compose("div", "split-layout roster-split", ledger("Leadership", ["Post", "Agent"], leadership), ledger("Agents", ["Agent"], ranks)) }], [{ label: "Agents", value: String(roster.length) }]);
  }

  async function open(buttonEl) {
    const access = getAccess();
    buttonEl.disabled = true;
    try {
      const rows = await rpc("field_roster");
      if (access === getAccess() && buttonEl.checkVisibility()) render(rows);
    } catch (error) {
      if (access === getAccess() && buttonEl.checkVisibility()) show([{ type: "facts", items: [{ label: "Could not load the roster", value: error.message, wide: true }] }]);
    } finally {
      buttonEl.disabled = false;
    }
  }

  return { open };
}
