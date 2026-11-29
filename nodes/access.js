// Terminal access, as decided by the database.
//
// The rank catalog, flag meanings, and permission matrix live in Supabase (public.my_access).
// The client only asks "can this session do X?" and renders accordingly; RLS and the RPCs
// enforce the same capabilities server-side, so nothing here is a security boundary.

export const NODES = [
  { id: "command", label: "NODE-0X-COMMAND", title: "Command", description: "Personnel roster, budget ledger, and budget forms." },
  { id: "watchtower", label: "NODE-01-WATCHTOWER", title: "Watchtower", description: "Authoritative record of successful traces and high-priority investigations." },
  { id: "library", label: "NODE-02-LIBRARY", title: "Library", description: "Administrative records, directives, and personnel badges." },
  { id: "schoolhouse", label: "NODE-03-SCHOOLHOUSE", title: "Schoolhouse", description: "Isolated training simulations and compliance exercises." }
];

const NO_ACCESS = Object.freeze({
  userId: undefined,
  agentName: "",
  rank: null,
  rankKey: null,
  abbrev: "",
  flags: [],
  assignableRanks: [],
  flagCatalog: [],
  can: () => false,
  nodes: []
});

export function createAccess(record) {
  if (!record) return NO_ACCESS;
  const capabilities = new Set(Array.isArray(record.capabilities) ? record.capabilities : []);
  const can = (capability) => capabilities.has(capability);
  return Object.freeze({
    userId: record.user_id,
    agentName: String(record.agent_name ?? "").trim(),
    rank: record.rank ?? null,
    rankKey: record.rank_key ?? null,
    abbrev: record.abbrev ?? "",
    flags: Array.isArray(record.flags) ? [...record.flags] : [],
    assignableRanks: Array.isArray(record.assignable_ranks) ? [...record.assignable_ranks] : [],
    flagCatalog: Array.isArray(record.flag_catalog) ? [...record.flag_catalog] : [],
    can,
    nodes: NODES.filter((node) => can(`node.${node.id}`))
  });
}

export async function loadAccess(client) {
  const { data, error } = await client.rpc("my_access");
  if (error) throw error;
  return data ? createAccess(data) : null;
}
