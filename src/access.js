import { unwrap } from "./db.js";

export const NODES = [
  { id: "command", icon: "command", code: "NODE-0X", title: "COMMAND" },
  { id: "watchtower", icon: "watchtower", code: "NODE-01", title: "WATCHTOWER" },
  { id: "depot", icon: "logistics", code: "NODE-02", title: "DEPOT" },
  { id: "schoolhouse", icon: "schoolhouse", code: "NODE-03", title: "SCHOOLHOUSE" }
].map((node) => ({ ...node, label: `${node.code}-${node.title}` }));

export const SESSION_EXPIRED = "Your sign-in session has expired. Sign in again.";
const NO_ACCESS = createAccess({});

export function createAccess(record) {
  if (!record) return NO_ACCESS;
  const capabilities = new Set(Array.isArray(record.capabilities) ? record.capabilities : []);
  const can = (capability) => capabilities.has(capability);
  return Object.freeze({
    signature: JSON.stringify(record),
    userId: record.user_id,
    agentName: String(record.agent_name ?? "").trim(),
    rank: record.rank ?? null,
    rankKey: record.rank_key ?? null,
    flags: Array.isArray(record.flags) ? [...record.flags] : [],
    ncfoRanks: Array.isArray(record.ncfo_ranks) ? [...record.ncfo_ranks] : [],
    assignableRanks: Array.isArray(record.assignable_ranks) ? [...record.assignable_ranks] : [],
    assignableFlags: Array.isArray(record.assignable_flags) ? [...record.assignable_flags] : [],
    flagCatalog: Array.isArray(record.flag_catalog) ? [...record.flag_catalog] : [],
    can,
    nodes: NODES.filter((node) => can(`node.${node.id}`))
  });
}

export async function loadAccess(client) {
  const data = await unwrap(client.rpc("my_access"));
  return data ? createAccess(data) : null;
}
