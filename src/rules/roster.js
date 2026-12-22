import { NODES } from "../access.js";

export const nodeAssignmentLabel = (id) => NODES.find((node) => node.id === id)?.label ?? "Unsorted";
export const nodeAssignmentOptions = [{ value: "", label: "Unsorted" }, ...NODES.filter((node) => !node.parent).map(({ id, label }) => ({ value: id, label }))];
export const subnodeAssignmentOptions = [{ value: "", label: "None" }, ...NODES.filter((node) => node.parent && node.id !== "collator").map(({ id, label }) => ({ value: id, label }))];
