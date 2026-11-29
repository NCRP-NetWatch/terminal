import test from "node:test";
import assert from "node:assert/strict";
import { NODES, createAccess, loadAccess } from "../nodes/access.js";

test("a missing access record grants nothing", () => {
  const access = createAccess(null);
  assert.equal(access.can("node.watchtower"), false);
  assert.deepEqual(access.nodes, []);
  assert.deepEqual(access.flags, []);
});

test("capabilities from the server drive node visibility, in catalog order", () => {
  const access = createAccess({
    user_id: "u1",
    agent_name: "  Vex  ",
    rank: "Agent",
    rank_key: "agent",
    flags: ["INVESTIGATIONS"],
    capabilities: ["node.library", "node.watchtower", "watchtower.view"]
  });
  assert.equal(access.agentName, "Vex");
  assert.equal(access.can("watchtower.view"), true);
  assert.equal(access.can("watchtower.investigate"), false, "flags alone never grant a capability client-side");
  assert.deepEqual(access.nodes.map((node) => node.id), ["watchtower", "library"]);
});

test("every node is gated by a node.<id> capability", () => {
  const access = createAccess({ capabilities: NODES.map((node) => `node.${node.id}`) });
  assert.equal(access.nodes.length, NODES.length);
});

test("loadAccess reads my_access and surfaces RPC errors", async () => {
  const ok = await loadAccess({ rpc: async (name) => ({ data: name === "my_access" ? { user_id: "u1", capabilities: [] } : null }) });
  assert.equal(ok.userId, "u1");
  assert.equal(await loadAccess({ rpc: async () => ({ data: null }) }), null);
  await assert.rejects(loadAccess({ rpc: async () => ({ error: new Error("denied") }) }), /denied/);
});
