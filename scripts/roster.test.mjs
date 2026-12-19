import assert from "node:assert/strict";
import test from "node:test";
import { groupFieldRoster } from "../src/rules/roster.js";

test("field roster places each agent once by NODE, prioritizing leadership posts", () => {
  const posts = [{ key: "chief", node: "watchtower", label: "NODE Chief", seats: 2 }];
  const agents = [
    { agent_name: "Chief", post: "chief", node_assignment: "command" },
    { agent_name: "Agent", node_assignment: "watchtower", flags: ["COMMAND", "EXTERNAL AFFAIRS"] },
    { agent_name: "Liaison", node_assignment: "collator", flags: ["WATCHTOWER"] },
    { agent_name: "Unassigned", flags: ["COMMAND"] }
  ];
  const groups = groupFieldRoster(agents, posts);
  const people = (id) => groups.find((group) => group.id === id).people.map((person) => person.agent_name);
  assert.deepEqual(people("watchtower"), ["Chief", "Agent"]);
  assert.deepEqual(people("collator"), ["Liaison"]);
  assert.deepEqual(people("unsorted"), ["Unassigned"]);
  assert.deepEqual(people("command"), []);
  assert.deepEqual(groups.find(({ id }) => id === "watchtower").vacant, ["NODE Chief"]);
  assert.equal(groups.flatMap(({ people }) => people).length, agents.length);
});
