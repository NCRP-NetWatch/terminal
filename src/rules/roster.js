import { NODES } from "../access.js";
import { compareText, personLabel } from "./format.js";

export const nodeAssignmentLabel = (id) => NODES.find((node) => node.id === id)?.label ?? "Unsorted";
export const nodeAssignmentOptions = [{ value: "", label: "Unsorted" }, ...NODES.filter((node) => !node.parent).map(({ id, label }) => ({ value: id, label }))];
export const subnodeAssignmentOptions = [{ value: "", label: "None" }, ...NODES.filter((node) => node.parent).map(({ id, label }) => ({ value: id, label }))];
export const vacantPosts = (posts, people) => posts.filter((post) => post.seats).flatMap((post) => Array(Math.max(0, post.seats - people.filter((person) => person.active && [person.post, person.subnode_post].includes(post.key)).length)).fill(post));

const SAC = "sac";
const placedAt = (node) => (person) => node.parent ? person.subnode_assignment === node.id : person.home_node === node.id && !person.subnode_assignment;

export function chainOf(people, posts, { groups, groupOf, describe }) {
  const active = people.filter((person) => person.active !== false && person.rank && ![...groups.keys()].includes(groupOf(person)));
  const roots = active.filter((person) => person.post === SAC || person.rank_key === SAC);
  const links = [];
  const agent = (person, size) => ({ id: person.user_id, glyph: "agent", name: personLabel(person.agent_name), level: person.level ?? 0, size, ...describe(person) });
  const open = (post, index) => ({ id: `open-${post.key}-${index}`, glyph: "open", name: "Vacant", detail: post.label, tone: "warning", facts: [{ term: "Post", description: post.label }] });
  const vacant = vacantPosts(posts, people);
  const taken = new Set(roots);

  function branchOf(node) {
    const members = active.filter((person) => !taken.has(person) && placedAt(node)(person)).sort((a, b) => leads(b) - leads(a) || (b.level ?? 0) - (a.level ?? 0) || compareText(a.agent_name, b.agent_name));
    const empty = vacant.filter((post) => post.node === node.id && post.key !== SAC);
    const inner = NODES.filter((entry) => entry.parent === node.id).map(branchOf).filter(Boolean);
    const office = { id: `office-${node.id}`, glyph: "office", icon: node.icon, code: node.code, name: node.title, detail: members.length ? `${members.length} assigned` : "None assigned", size: node.parent ? "node" : "lead" };
    if (node.parent && !members.length && !empty.length) return null;
    function leads(person) { return Number(posts.some((post) => post.node === node.id && [person.post, person.subnode_post].includes(post.key))); }
    links.push(...members.map((person) => leads(person)
      ? { from: person.user_id, to: office.id, kind: "command", beside: true, words: ["Leads", "Led by"] }
      : { from: office.id, to: person.user_id, kind: "assigned", words: ["Assigned agents", "Assigned to"] }));
    links.push(...inner.map((branch) => ({ from: office.id, to: branch.office.id, kind: "command", words: ["SUBNODES", "Under"] })));
    links.push(...empty.map((post, index) => ({ from: `open-${post.key}-${index}`, to: office.id, kind: "suspected", beside: true, words: ["Leads", "Open post"] })));
    return { office, rows: [...empty.map(open), ...members.map((person) => agent(person))], inner };
  }

  const branches = NODES.filter((node) => !node.parent).map(branchOf).filter(Boolean);
  const top = roots.length ? roots.map((person) => agent(person, "lead")) : vacant.filter(({ key }) => key === SAC).slice(0, 1).map(open);
  links.push(...top.flatMap((root) => branches.map((branch) => ({ from: root.id, to: branch.office.id, kind: root.glyph === "open" ? "suspected" : "command" }))));
  const apart = [...groups].map(([id, label]) => ({ apart: true, label, rows: people.filter((person) => groupOf(person) === id).map((person) => agent(person)) })).filter(({ rows }) => rows.length);
  return { layout: "tiers", roots: top, branches: [...branches, ...apart], links, names: { office: "NODE", open: "Vacant post", suspected: "Post not filled", command: "Chain of command", assigned: "Assigned" } };
}
