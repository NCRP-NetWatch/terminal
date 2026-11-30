import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./config.js";
import { NODES, createAccess, loadAccess } from "./access.js";
import { loadBadge, namespaceBadgeSvgIds, renderBadgeSvg } from "./badges/badges.js";
import { card } from "./ui/dom.js";
import { createDialog } from "./ui/dialog.js";
import { renderNavButtons } from "./ui/navigation.js";
import { createCommandNode } from "./nodes/command/index.js";
import { createLibraryNode } from "./nodes/library/index.js";
import { createSchoolhouseNode } from "./nodes/schoolhouse/index.js";
import { createWatchtowerNode } from "./nodes/watchtower/index.js";

const NODE_FACTORIES = {
  command: createCommandNode,
  watchtower: createWatchtowerNode,
  library: createLibraryNode,
  schoolhouse: createSchoolhouseNode
};

const READ_ONLY_PROFILE = "This profile is read-only. Ask an administrator to set your agent name.";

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
const loadedNodes = new Set();
let activeUserId;
let activeNodeId = "home";
let sessionRequestId = 0;
let nodeRenderRequestId = 0;
let homeBadgeRequestId = 0;
let sessionGeneration = 0;

function showAuthGate(message, { signIn = false, signOut = !signIn, agentNameForm = false } = {}) {
  terminalAppEl.hidden = true;
  authGateEl.hidden = false;
  authMessageEl.textContent = message;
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
  homeBadgeRequestId += 1;
  access = createAccess(null);
  loadedNodes.clear();
  homeViewEl.hidden = true;
  hideNodes();
  for (const { controller } of Object.values(nodes)) controller.reset?.();
  nodeNavEl.replaceChildren();
  subNavEl.replaceChildren();
}

function renderNodeNav(activeId) {
  renderNavButtons(nodeNavEl, [{ id: "home", icon: "home", label: "HOME" }, ...access.nodes], {
    activeId,
    onSelect: (nodeId) => nodeId === "home" ? showHome() : void renderNode(nodeId)
  });
}

function showHome() {
  if (!access.userId) return;
  nodeRenderRequestId += 1;
  activeNodeId = "home";
  homeTitleEl.textContent = `${access.rank} ${access.agentName}`;
  void renderHomeBadge(access);
  homeNodeGridEl.replaceChildren(...access.nodes.map((node) => card({
    label: node.label,
    title: node.title,
    description: node.description,
    icon: node.icon,
    onClick: () => void renderNode(node.id)
  })));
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
  if (loadedNodes.has(nodeId)) return;
  const generation = sessionGeneration;
  await nodes[nodeId].controller.load?.();
  if (generation === sessionGeneration) loadedNodes.add(nodeId);
}

async function renderNode(nodeId) {
  if (!access.nodes.some((node) => node.id === nodeId)) return;

  const requestId = ++nodeRenderRequestId;
  const { viewEl, controller } = nodes[nodeId];
  homeBadgeRequestId += 1;
  activeNodeId = nodeId;
  homeViewEl.hidden = true;
  renderNodeNav(nodeId);
  hideNodes(nodeId);

  subNavEl.replaceChildren(document.createTextNode("CONNECTING TO NODE…"));
  viewEl.hidden = false;
  controller.show?.();

  try {
    await loadNodeData(nodeId);
    if (requestId !== nodeRenderRequestId) return;
    subNavEl.replaceChildren();
    controller.show?.();
  } catch (error) {
    if (requestId !== nodeRenderRequestId) return;
    console.error(error);
    const message = `Unable to load this node. ${error.message ?? error}`;
    subNavEl.replaceChildren(document.createTextNode(message));
    controller.showError?.(message);
  }
}

async function activateSession(session) {
  const requestId = ++sessionRequestId;

  if (!session?.user) {
    clearTerminalData();
    activeUserId = undefined;
    showAuthGate("Authenticate with Discord to access your assigned node.", { signIn: true });
    return;
  }

  if (activeUserId !== session.user.id) {
    clearTerminalData();
    activeUserId = session.user.id;
  }

  showAuthGate("Verifying personnel record…");

  let sessionAccess;
  try {
    sessionAccess = await loadAccess(supabaseClient);
  } catch (error) {
    if (requestId !== sessionRequestId) return;
    console.error(error);
    showAuthGate("Unable to verify your personnel record. Please try again or contact an administrator.");
    return;
  }
  if (requestId !== sessionRequestId) return;

  if (!sessionAccess) {
    showAuthGate("Your personnel profile was not found. Contact an administrator.");
    return;
  }

  access = sessionAccess;

  if (!access.agentName) {
    if (!access.can("profile.rename")) {
      showAuthGate(READ_ONLY_PROFILE);
      return;
    }
    agentNameInputEl.value = "";
    showAuthGate("Set your in-character agent name to request terminal access.", { agentNameForm: true });
    agentNameInputEl.focus();
    return;
  }

  if (!access.rank) {
    showAuthGate("Your agent name is on file. A rank has not been assigned yet; contact a Section Chief for access.");
    return;
  }

  if (!access.nodes.length) {
    showAuthGate("Your rank does not grant terminal access. Contact an administrator.");
    return;
  }

  authGateEl.hidden = true;
  terminalAppEl.hidden = false;
  showHome();
}

async function saveAgentName(event) {
  event.preventDefault();
  if (!access.can("profile.rename")) {
    authMessageEl.textContent = READ_ONLY_PROFILE;
    return;
  }
  const agentName = agentNameInputEl.value.trim();
  const userId = activeUserId;
  if (!userId) return;
  if (!agentName) {
    authMessageEl.textContent = "Enter an agent name before saving.";
    agentNameInputEl.focus();
    return;
  }

  saveAgentNameBtn.disabled = true;
  authMessageEl.textContent = "Saving your agent name…";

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
    authMessageEl.textContent = "Could not save your agent name. Check your connection and try again.";
    return;
  } finally {
    saveAgentNameBtn.disabled = false;
  }

  if (activeUserId !== userId) return;
  if (result.error || !result.data) {
    console.error(result.error);
    authMessageEl.textContent = "Could not save your agent name. Please try again or contact an administrator.";
    return;
  }

  await activateSession({ user: { id: userId } });
}

async function signInWithDiscord() {
  signInBtn.disabled = true;
  authMessageEl.textContent = "Redirecting to Discord…";
  const redirectTo = `${window.location.origin}${window.location.pathname}`;
  const { error } = await supabaseClient.auth.signInWithOAuth({ provider: "discord", options: { redirectTo } });
  if (error) {
    authMessageEl.textContent = `Discord sign-in failed. ${error.message}`;
    signInBtn.disabled = false;
  }
}

async function signOut() {
  if (!supabaseClient) return;
  const { error } = await supabaseClient.auth.signOut();
  if (error) authMessageEl.textContent = `Could not sign out. ${error.message}`;
}

async function init() {
  if (!window.supabase?.createClient) {
    showAuthGate("The Supabase client could not be loaded. Refresh the page and try again.", { signOut: false });
    return;
  }

  supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  signInBtn.addEventListener("click", () => void signInWithDiscord());
  for (const signOutButton of [authSignOutBtn, $("signOutBtn")]) signOutButton.addEventListener("click", () => void signOut());
  agentNameFormEl.addEventListener("submit", (event) => void saveAgentName(event));

  supabaseClient.auth.onAuthStateChange((event, session) => {
    if (event === "TOKEN_REFRESHED") return;
    window.setTimeout(() => void activateSession(session), 0);
  });

  const { data, error } = await supabaseClient.auth.getSession();
  if (error) {
    showAuthGate(`Unable to read the sign-in session. ${error.message}`, { signIn: true });
    return;
  }
  await activateSession(data.session);
}

void init();
