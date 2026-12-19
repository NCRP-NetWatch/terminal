import assert from "node:assert/strict";
import test from "node:test";
import { groupFieldRoster, rosterFlagCounts } from "../src/rules/roster.js";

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

test("role counts use flags regardless of NODE or post and count a person only once per flag", () => {
  assert.deepEqual(rosterFlagCounts([
    { node_assignment: "callbox", permission_flags: ["NCPD LIAISON", "NCPD LIAISON"] },
    { node_assignment: "watchtower", permission_flags: ["WATCHTOWER", "NCPD LIAISON"] },
    { node_assignment: "collator", post: "collator-arasaka", permission_flags: ["EXTERNAL AFFAIRS"] },
    { node_assignment: "collator", permission_flags: ["EXTERNAL AFFAIRS"] }
  ]), [
    { label: "EXTERNAL AFFAIRS", value: "2" },
    { label: "NCPD LIAISON", value: "2" },
    { label: "WATCHTOWER", value: "1" }
  ]);
});
