import { NODES, OPEN_NODES } from "../access.js";

export const nodeAssignmentLabel = (id) => NODES.find((node) => node.id === id)?.label ?? "Unsorted";
export const nodeAssignmentOptions = [{ value: "", label: "Unsorted" }, ...NODES.filter((node) => !node.parent).map(({ id, label }) => ({ value: id, label }))];
export const subnodeAssignmentOptions = [{ value: "", label: "None" }, ...OPEN_NODES.filter((node) => node.parent && node.id !== "collator").map(({ id, label }) => ({ value: id, label }))];
export const vacantPosts = (posts, people) => posts.filter((post) => post.seats).flatMap((post) => Array(Math.max(0, post.seats - people.filter((person) => person.active && [person.post, person.subnode_post].includes(post.key)).length)).fill(post));
