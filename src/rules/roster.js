import { NODES } from "../access.js";

export const nodeAssignmentLabel = (id) => NODES.find((node) => node.id === id)?.label ?? "Unsorted";
export const nodeAssignmentOptions = [{ value: "", label: "Unsorted" }, ...NODES.filter((node) => !node.parent).map(({ id, label }) => ({ value: id, label }))];
export const subnodeAssignmentOptions = [{ value: "", label: "None" }, ...NODES.filter((node) => node.parent).map(({ id, label }) => ({ value: id, label }))];

// Counts are derived from effective NODE and additional permission flags, never post capacity.
export function rosterFlagCounts(roster) {
  const totals = new Map();
  for (const person of roster) {
    for (const flag of new Set(person.permission_flags ?? [])) totals.set(flag, (totals.get(flag) ?? 0) + 1);
  }
  return [...totals].sort(([a], [b]) => a.localeCompare(b)).map(([label, value]) => ({ label, value: String(value) }));
}

// A SUBNODE assignment takes roster precedence; a home NODE remains visible as a loan.
export function groupFieldRoster(roster, posts) {
  const byNode = new Map(NODES.map((node) => [node.id, { ...node, people: [], vacant: [] }]));
  const unsorted = { id: "unsorted", label: "Unsorted", people: [], vacant: [] };
  const byPost = new Map(posts.map((post) => [post.key, post]));
  for (const person of roster) {
    const post = byPost.get(person.post);
    const node = person.subnode_assignment ?? post?.node ?? person.node_assignment;
    const loanFrom = NODES.some((item) => item.id === node && item.parent) && person.home_node ? nodeAssignmentLabel(person.home_node) : null;
    (byNode.get(node) ?? unsorted).people.push({ ...person, postLabel: post?.label, loanFrom });
  }
  for (const post of posts) {
    const count = roster.filter((person) => person.post === post.key).length;
    const group = byNode.get(post.node);
    if (group && post.seats) for (let i = count; i < post.seats; i++) group.vacant.push(post.label);
  }
  return [...byNode.values(), unsorted];
}
