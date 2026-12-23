export const NODES = [
  { id: "command", icon: "command", code: "NODE-0X", title: "COMMAND" },
  { id: "callbox", icon: "callbox", code: "NODE-0X1", title: "CALLBOX", parent: "command" },
  { id: "collator", icon: "collator", code: "NODE-0X2", title: "COLLATOR", parent: "command" },
  { id: "watchtower", icon: "watchtower", code: "NODE-01", title: "WATCHTOWER" },
  { id: "wellhouse", icon: "wellhouse", code: "NODE-01A", title: "WELLHOUSE", parent: "watchtower" },
  { id: "warren", icon: "warren", code: "NODE-01B", title: "WARREN", parent: "watchtower", restricted: true },
  { id: "depot", icon: "logistics", code: "NODE-02", title: "DEPOT" },
  { id: "academy", icon: "academy", code: "NODE-03", title: "ACADEMY" },
  { id: "bridewell", icon: "bridewell", code: "NODE-04", title: "BRIDEWELL" }
].map((node) => ({ ...node, label: `${node.code}-${node.title}` }));

export const OPEN_NODES = NODES.filter((node) => !node.restricted);
export const hostOf = (id) => NODES.find((node) => node.id === id)?.parent ?? id;
export const postLabel = (post) => `${NODES.find((node) => node.id === post.node)?.title ?? post.node} · ${post.label}`;

export const NO_ACCESS = createAccess({});

function createAccess(record) {
  const capabilities = new Set(record.capabilities);
  const can = (capability) => capabilities.has(capability);
  const sees = (capability) => can(capability) || can("oversight");
  const classifications = record.classifications ?? [];
  return Object.freeze({
    signature: record.signature ?? JSON.stringify(record),
    userId: record.user_id,
    active: record.active !== false,
    restriction: record.restriction ?? null,
    agentName: String(record.agent_name ?? "").trim(),
    rank: record.rank ?? null,
    rankKey: record.rank_key ?? null,
    badgeNodes: record.badge_nodes ?? [],
    title: record.title ?? null,
    titleKey: record.title_key ?? null,
    homeNode: record.home_node ?? null,
    subnodeAssignment: record.subnode_assignment ?? null,
    canAssumeActingSac: Boolean(record.can_assume_acting_sac),
    actingSac: record.acting_sac ?? null,
    officersAhead: record.officers_ahead ?? [],
    flags: record.flags ?? [],
    ncfoRanks: record.ncfo_ranks ?? [],
    ncpdRanks: record.ncpd_ranks ?? [],
    assignableRanks: record.assignable_ranks ?? [],
    assignableFlags: record.assignable_flags ?? [],
    flagCatalog: record.flag_catalog ?? [],
    leadershipPosts: record.leadership_posts ?? [],
    lists: record.lists ?? [],
    can,
    sees,
    clearance: (capability) => record.clearances?.[capability] ?? null,
    classifications,
    classified: record.classified ?? {},
    classification: (key) => classifications.find((entry) => entry.key === key) ?? null,
    text: (key, values = {}) => (record.texts?.[key] ?? "").replace(/\{(\w+)\}/g, (token, name) => values[name] ?? token),
    nodes: NODES.filter((node) => can(`node.${node.id}`) && can(`node.${hostOf(node.id)}`))
  });
}

export async function loadAccess(rpc, known) {
  const data = await rpc("my_access", { p_known: known?.signature ?? null });
  return { access: data?.unchanged ? known : data && createAccess(data), maintenance: data?.maintenance ?? null };
}
