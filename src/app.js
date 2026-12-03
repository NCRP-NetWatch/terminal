import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./config.js";
import { NODES, createAccess, loadAccess } from "./access.js";
import { getRankTone, loadBadge, namespaceBadgeSvgIds, renderBadgeSvg } from "./badges/badges.js";
import { card } from "./ui/dom.js";
import { createDialog } from "./ui/dialog.js";
import { renderNavButtons } from "./ui/navigation.js";
import { createCommandNode } from "./nodes/command/index.js";
import { createDepotNode } from "./nodes/depot/index.js";
import { createSchoolhouseNode } from "./nodes/schoolhouse/index.js";
import { createWatchtowerNode } from "./nodes/watchtower/index.js";

const NODE_FACTORIES = {
  command: createCommandNode,
  watchtower: createWatchtowerNode,
  depot: createDepotNode,
  schoolhouse: createSchoolhouseNode
};

const STALE_AFTER = 60_000;
const READ_ONLY_RECORD = "Your personnel record is read-only. Ask an administrator to set your agent name.";

const $ = (id) => document.getElementById(id);
const authGateEl = $("authGate");
const authMessageEl = $("authMessage");
const signInBtn = $("discordSignIn");
const authSignOutBtn = $("authSignOut");
const agentNameFormEl = $("agentNameForm");
const agentNameInputEl = $("agentNameInput");
const saveAgentNameBtn = $("saveAgentName");
const terminalAppEl = $("terminalApp");
const homeViewEl = $("homeView");
const homeTitleEl = $("homeTitle");
const homeBadgeEl = $("homeBadge");
const homeNodeGridEl = $("homeNodeGrid");
const nodeNavEl = $("nodeNav");
const subNavEl = $("subNav");

let access = createAccess(null);
let supabaseClient;

const dialog = createDialog($("dialog"));
const nodeContext = {
  subNavEl,
  badgeNavEl: $("badgeNav"),
  dialog,
  activeNodeNames: NODES.map((node) => node.label),
  getSupabaseClient: () => supabaseClient,
  getAccess: () => access,
  can: (capability) => access.can(capability)
};
const nodes = Object.fromEntries(NODES.map((node) => {
  const viewEl = $(`${node.id}View`);
  viewEl.querySelector(":scope > .node-title").textContent = node.label;
  return [node.id, { viewEl, controller: NODE_FACTORIES[node.id]({ ...nodeContext, viewEl }) }];
}));
const loadedAt = new Map();
let activeUserId;
let activeNodeId = "home";
let sessionRequestId = 0;
let nodeRenderRequestId = 0;
let homeBadgeRequestId = 0;
let sessionGeneration = 0;

const say = (text) => { authMessageEl.textContent = text; };

function showAuthGate(message, { signIn = false, signOut = !signIn, agentNameForm = false } = {}) {
  terminalAppEl.hidden = true;
  authGateEl.hidden = false;
  say(message);
  signInBtn.hidden = !signIn;
  authSignOutBtn.hidden = !signOut;
  agentNameFormEl.hidden = !agentNameForm;
}

function hideNodes(exceptId) {
  dialog.close();
  for (const [nodeId, { viewEl, controller }] of Object.entries(nodes)) {
    if (nodeId === exceptId) continue;
    viewEl.hidden = true;
    controller.hide?.();
  }
}

function clearTerminalData() {
  sessionGeneration += 1;
  nodeRenderRequestId += 1;
  access = createAccess(null);
  loadedAt.clear();
  homeViewEl.hidden = true;
  hideNodes();
  for (const { controller } of Object.values(nodes)) controller.reset?.();
  nodeNavEl.replaceChildren();
  subNavEl.replaceChildren();
}

function renderNodeNav(activeId) {
  renderNavButtons(nodeNavEl, [{ id: "home", label: "HOME" }, ...access.nodes], {
    activeId,
    onSelect: (nodeId) => nodeId === "home" ? showHome() : void renderNode(nodeId)
  });
}

function showHome() {
  if (!access.userId) return;
  nodeRenderRequestId += 1;
  activeNodeId = "home";
  homeTitleEl.textContent = `${access.rank} ${access.agentName}`;
  homeTitleEl.dataset.tone = getRankTone(access.rankKey);
  void renderHomeBadge(access);
  homeNodeGridEl.replaceChildren(...access.nodes.map((node) => card({ ...node, onClick: () => void renderNode(node.id) })));
  hideNodes();
  homeViewEl.hidden = false;
  subNavEl.replaceChildren();
  renderNodeNav("home");
}

async function renderHomeBadge(sessionAccess) {
  const requestId = ++homeBadgeRequestId;
  homeBadgeEl.hidden = true;
  homeBadgeEl.replaceChildren();
  if (!sessionAccess.rankKey) return;

  try {
    const badge = await loadBadge(sessionAccess.rankKey);
    if (!badge || requestId !== homeBadgeRequestId || access !== sessionAccess || activeNodeId !== "home") return;
    homeBadgeEl.innerHTML = namespaceBadgeSvgIds(renderBadgeSvg(badge.svgText, { "[AGENT NAME]": sessionAccess.agentName }));
    homeBadgeEl.setAttribute("aria-label", `${sessionAccess.rank} badge for ${sessionAccess.agentName}`);
    homeBadgeEl.hidden = false;
  } catch (error) {
    console.error("Could not load the home badge", error);
  }
}

async function loadNodeData(nodeId) {
  const generation = sessionGeneration;
  await nodes[nodeId].controller.load();
  if (generation === sessionGeneration) loadedAt.set(nodeId, Date.now());
}

function refreshIfStale() {
  const editing = document.activeElement?.matches("input:not([type=search]), select, textarea");
  if (editing || document.hidden || !(Date.now() - loadedAt.get(activeNodeId) > STALE_AFTER)) return;
  loadedAt.set(activeNodeId, Date.now());
  loadNodeData(activeNodeId).catch(console.error);
}

async function renderNode(nodeId) {
  if (!access.nodes.some((node) => node.id === nodeId)) return;

  const requestId = ++nodeRenderRequestId;
  const { viewEl, controller } = nodes[nodeId];
  activeNodeId = nodeId;
  homeViewEl.hidden = true;
  renderNodeNav(nodeId);
  hideNodes(nodeId);

  viewEl.hidden = false;
  controller.show();
  if (loadedAt.has(nodeId)) return refreshIfStale();

  try {
    await loadNodeData(nodeId);
    if (requestId !== nodeRenderRequestId) return;
    controller.show();
  } catch (error) {
    if (requestId !== nodeRenderRequestId) return;
    console.error(error);
    const message = `Could not load this node. ${error.message ?? error}`;
    subNavEl.replaceChildren(message);
    controller.showError?.(message);
  }
}

async function activateSession(session) {
  const requestId = ++sessionRequestId;

  if (!session?.user) {
    clearTerminalData();
    activeUserId = undefined;
    return showAuthGate("Authenticate with Discord to access the NetWatch Terminal.", { signIn: true });
  }

  if (activeUserId !== session.user.id) {
    clearTerminalData();
    activeUserId = session.user.id;
  }

  const verified = access.userId === session.user.id;
  if (!verified) showAuthGate("Verifying personnel record…");

  let sessionAccess;
  try {
    sessionAccess = await loadAccess(supabaseClient);
  } catch (error) {
    if (requestId !== sessionRequestId) return;
    console.error(error);
    if (verified) return;
    return showAuthGate("Could not verify your personnel record. Try again or contact an administrator.");
  }
  if (requestId !== sessionRequestId || (verified && sessionAccess?.signature === access.signature)) return;
  if (verified) clearTerminalData();

  if (!sessionAccess) return showAuthGate("Your personnel record was not found. Contact an administrator.");

  access = sessionAccess;

  if (!access.agentName) {
    if (!access.can("profile.rename")) return showAuthGate(READ_ONLY_RECORD);
    agentNameInputEl.value = "";
    showAuthGate("Set your in-character agent name to request Terminal access.", { agentNameForm: true });
    agentNameInputEl.focus();
    return;
  }

  if (!access.rank) return showAuthGate("Your agent name is on file. A rank has not been assigned yet; ranks are assigned by personnel with the COMMAND designation.");
  if (!access.nodes.length) return showAuthGate("Your rank does not grant Terminal access. Contact an administrator.");

  authGateEl.hidden = true;
  terminalAppEl.hidden = false;
  if (verified && access.nodes.some((node) => node.id === activeNodeId)) return renderNode(activeNodeId);
  showHome();
}

async function saveAgentName(event) {
  event.preventDefault();
  if (!access.can("profile.rename")) return say(READ_ONLY_RECORD);
  const agentName = agentNameInputEl.value.trim();
  const userId = activeUserId;
  if (!userId) return;
  if (!agentName) {
    say("Enter an agent name before saving.");
    return agentNameInputEl.focus();
  }

  saveAgentNameBtn.disabled = true;
  say("Saving your agent name…");

  let result;
  try {
    result = await supabaseClient
      .from("profiles")
      .update({ agent_name: agentName })
      .eq("user_id", userId)
      .select("user_id")
      .maybeSingle();
  } catch (error) {
    console.error(error);
    return say("Could not save your agent name. Check your connection and try again.");
  } finally {
    saveAgentNameBtn.disabled = false;
  }

  if (activeUserId !== userId) return;
  if (result.error?.code === "23505") return say("Another agent already uses that name. Choose a different agent name.");
  if (result.error || !result.data) {
    console.error(result.error);
    return say("Could not save your agent name. Try again or contact an administrator.");
  }

  await activateSession({ user: { id: userId } });
}

async function signInWithDiscord() {
  signInBtn.disabled = true;
  say("Redirecting to Discord…");
  const redirectTo = `${window.location.origin}${window.location.pathname}`;
  const { error } = await supabaseClient.auth.signInWithOAuth({ provider: "discord", options: { redirectTo } });
  if (error) {
    say(`Could not sign in with Discord. ${error.message}`);
    signInBtn.disabled = false;
  }
}

async function signOut() {
  if (!supabaseClient) return;
  const { error } = await supabaseClient.auth.signOut();
  if (error) say(`Could not disconnect. ${error.message}`);
}

async function init() {
  if (!window.supabase?.createClient) return showAuthGate("The Supabase client could not be loaded. Refresh the page and try again.", { signOut: false });

  supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  signInBtn.addEventListener("click", () => void signInWithDiscord());
  for (const signOutButton of [authSignOutBtn, $("signOutBtn")]) signOutButton.addEventListener("click", () => void signOut());
  subNavEl.addEventListener("click", refreshIfStale);
  document.addEventListener("visibilitychange", refreshIfStale);
  agentNameFormEl.addEventListener("submit", (event) => void saveAgentName(event));

  supabaseClient.auth.onAuthStateChange((event, session) => {
    if (["INITIAL_SESSION", "TOKEN_REFRESHED"].includes(event)) return;
    window.setTimeout(() => void activateSession(session), 0);
  });

  const { data, error } = await supabaseClient.auth.getSession();
  if (error) return showAuthGate(`Could not read the sign-in session. ${error.message}`, { signIn: true });
  await activateSession(data.session);
}

void init();
