import { NODES } from "../access.js";

export const nodeAssignmentLabel = (id) => NODES.find((node) => node.id === id)?.label ?? "Unsorted";
export const nodeAssignmentOptions = [{ value: "", label: "Unsorted" }, ...NODES.map(({ id, label }) => ({ value: id, label }))];

// A leadership post determines the roster section; otherwise use the one NODE assignment.
export function groupFieldRoster(roster, posts) {
  const byNode = new Map(NODES.map((node) => [node.id, { ...node, people: [], vacant: [] }]));
  const unsorted = { id: "unsorted", label: "Unsorted", people: [], vacant: [] };
  const byPost = new Map(posts.map((post) => [post.key, post]));
  for (const person of roster) {
    const post = byPost.get(person.post);
    (byNode.get(post?.node ?? person.node_assignment) ?? unsorted).people.push({ ...person, postLabel: post?.label });
  }
  for (const post of posts) {
    const count = roster.filter((person) => person.post === post.key).length;
    const group = byNode.get(post.node);
    if (group && post.seats) for (let i = count; i < post.seats; i++) group.vacant.push(post.label);
  }
  return [...byNode.values(), unsorted];
}
