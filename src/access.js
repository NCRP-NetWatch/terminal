import { unwrap } from "./db.js";

export const NODES = [
  { id: "command", icon: "command", label: "NODE-0X-COMMAND", title: "Command", description: "Personnel roster, budget ledger, and budget forms." },
  { id: "watchtower", icon: "watchtower", label: "NODE-01-WATCHTOWER", title: "Watchtower", description: "Authoritative record of successful traces and high-priority investigations." },
  { id: "depot", icon: "logistics", label: "NODE-02-DEPOT", title: "Depot", description: "Logistics: equipment, weapons, vehicles, parts, requests, and work orders." },
  { id: "schoolhouse", icon: "schoolhouse", label: "NODE-03-SCHOOLHOUSE", title: "Schoolhouse", description: "Field office documents, personnel badges, isolated training simulations, and compliance exercises." }
];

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
