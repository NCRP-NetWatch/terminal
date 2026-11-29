import { createWatchtowerNode } from "./nodes/watchtower/index.js";
import { createLibraryNode } from "./nodes/library/index.js";
import { createSchoolhouseNode } from "./nodes/schoolhouse/index.js";
import { createBadgeSection } from "./nodes/library/badge-section.js";
import { createCommandNode } from "./nodes/command/index.js";
import { loadBadge, loadBadgeEntries, namespaceBadgeSvgIds, renderBadgeSvg } from "./nodes/badges.js";
import { NODES, createAccess, loadAccess } from "./nodes/access.js";
import { renderNavButtons } from "./nodes/navigation.js";
import { createNotesDialog } from "./nodes/notes.js";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./supabase-config.js";

const authGateEl = document.getElementById("authGate");
const authMessageEl = document.getElementById("authMessage");
const signInBtn = document.getElementById("discordSignIn");
const authSignOutBtn = document.getElementById("authSignOut");
const agentNameFormEl = document.getElementById("agentNameForm");
const agentNameInputEl = document.getElementById("agentNameInput");
const saveAgentNameBtn = document.getElementById("saveAgentName");
const terminalAppEl = document.getElementById("terminalApp");
const homeViewEl = document.getElementById("homeView");
const homeTitleEl = document.getElementById("homeTitle");
const homeBadgeEl = document.getElementById("homeBadge");
const homeNodeGridEl = document.getElementById("homeNodeGrid");
const nodeNavEl = document.getElementById("nodeNav");
const subNavEl = document.getElementById("subNav");
const signOutBtn = document.getElementById("signOutBtn");
const libraryContentEl = document.getElementById("libraryContent");

let access = createAccess(null);
const can = (capability) => access.can(capability);

const notesDialog = createNotesDialog({
  dialogEl: document.getElementById("notesDialog"),
  kickerEl: document.getElementById("notesKicker"),
  titleEl: document.getElementById("notesTitle"),
  bodyEl: document.getElementById("notesBody"),
  closeEl: document.getElementById("closeNotes")
});

const watchtower = createWatchtowerNode({
  viewEl: document.getElementById("watchtowerView"),
  titleEl: document.getElementById("watchtowerTitle"),
  subNavEl,
  searchEl: document.getElementById("dbSearch"),
  sortEl: document.getElementById("dbSort"),
  bodyEl: document.getElementById("dbBody"),
  notesDialog,
  databasePanelEl: document.getElementById("watchtowerDatabasePanel"),
  recorderPanelEl: document.getElementById("watchtowerRecorderPanel"),
  recorderFormEl: document.getElementById("traceRecorderForm"),
  recorderRowsEl: document.getElementById("traceRecorderRows"),
  targetSuggestionsEl: document.getElementById("watchtowerTargetSuggestions"),
  affiliationSuggestionsEl: document.getElementById("watchtowerAffiliationSuggestions"),
  statusSuggestionsEl: document.getElementById("watchtowerStatusSuggestions"),
  addRowBtn: document.getElementById("addTraceRow"),
  rowCountEl: document.getElementById("traceRowCount"),
  submitBatchBtn: document.getElementById("submitTraceBatch"),
  recorderMessageEl: document.getElementById("traceRecorderMessage"),
  can,
  onSubmitTraceBatch: submitTraceBatch,
  onAddNote: (row, text, kind = "NOTE", details = null) => runWatchtowerRpc("watchtower_add_note", {
    p_trace_id: row.id,
    p_text: text,
    p_kind: kind,
    p_details: details
  }),
  onUpdateRunner: (row, values) => runWatchtowerRpc("watchtower_update_runner", {
    p_trace_id: row.id,
    p_name: values.name,
    p_affiliation: values.affiliation,
    p_status: values.status
  })
});

const badges = createBadgeSection({
  viewEl: document.getElementById("libraryBadgesView"),
  badgeNavEl: document.getElementById("libraryBadgeNav"),
  badgePromptEl: document.getElementById("badgePrompt"),
  badgeWorkspaceEl: document.getElementById("badgeWorkspace"),
  previewEl: document.getElementById("preview"),
  placeholderFieldsEl: document.getElementById("placeholderFields"),
  downloadBtn: document.getElementById("downloadBadge"),
  canExport: () => can("library.badge_export")
});

const library = createLibraryNode({
  viewEl: document.getElementById("libraryView"),
  contentEl: libraryContentEl,
  subNavEl,
  badgeNavEl: document.getElementById("libraryBadgeNav"),
  badges
});

const schoolhouse = createSchoolhouseNode({
  viewEl: document.getElementById("schoolhouseView"),
  subNavEl
});

const command = createCommandNode({
  viewEl: document.getElementById("commandView"),
  subNavEl,
  activeNodeNames: NODES.map((node) => node.label),
  contentEl: document.getElementById("commandAccessContent"),
  budgetContentEl: document.getElementById("commandBudgetContent"),
  budgetFormContentEl: document.getElementById("commandBudgetFormContent"),
  entryContentEl: document.getElementById("commandBudgetEntryContent"),
  notesDialog,
  getSupabaseClient: () => supabaseClient,
  getAccess: () => access
});

const nodeControllers = { watchtower, library, schoolhouse, command };
const loadedNodes = new Set();
let supabaseClient;
let activeUserId;
let activeNodeId = "home";
let sessionRequestId = 0;
let nodeRenderRequestId = 0;
let homeBadgeRequestId = 0;
let sessionGeneration = 0;

function showAuthGate(message, { allowSignIn = false, allowSignOut = false, allowAgentNameForm = false } = {}) {
  terminalAppEl.hidden = true;
  authGateEl.hidden = false;
  authMessageEl.textContent = message;
  signInBtn.hidden = !allowSignIn;
  authSignOutBtn.hidden = !allowSignOut;
  agentNameFormEl.hidden = !allowAgentNameForm;
}

function clearTerminalData() {
  sessionGeneration += 1;
  nodeRenderRequestId += 1;
  homeBadgeRequestId += 1;
  access = createAccess(null);
  loadedNodes.clear();
  homeViewEl.hidden = true;
  watchtower.setData([]);
  library.setDocuments([]);
  badges.setData([]);
  command.reset();
  nodeNavEl.replaceChildren();
  subNavEl.replaceChildren();
}

function renderNodeNav(activeId = activeNodeId) {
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
  void renderHomeBadge(access);
  homeNodeGridEl.replaceChildren(...access.nodes.map((node) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "home-node-card";
    const label = document.createElement("span");
    label.className = "home-node-label";
    label.textContent = node.label;
    const title = document.createElement("strong");
    title.className = "home-node-title";
    title.textContent = node.title;
    const description = document.createElement("span");
    description.className = "home-node-description";
    description.textContent = node.description;
    card.append(label, title, description);
    card.addEventListener("click", () => void renderNode(node.id));
    return card;
  }));
  for (const controller of Object.values(nodeControllers)) controller.hide();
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
    homeBadgeEl.innerHTML = namespaceBadgeSvgIds(
      renderBadgeSvg(badge.svgText, { "[AGENT NAME]": sessionAccess.agentName })
    );
    homeBadgeEl.setAttribute("aria-label", `${sessionAccess.rank} badge for ${sessionAccess.agentName}`);
    homeBadgeEl.hidden = false;
  } catch (error) {
    console.error("Could not load the home badge", error);
  }
}

async function loadNodeData(nodeId, generation = sessionGeneration) {
  if (loadedNodes.has(nodeId)) return;

  if (nodeId === "watchtower") {
    let rows = [];
    if (can("watchtower.view")) {
      const { data, error } = await supabaseClient
        .from("watchtower_traces")
        .select("id, name, affiliation, traces, status, notes")
        .order("name", { ascending: true });
      if (error) throw error;
      rows = data ?? [];
    }
    if (generation !== sessionGeneration) return;
    watchtower.setData(rows);
    loadedNodes.add(nodeId);
    return;
  }

  if (nodeId === "library") {
    const [{ data, error }, badgeEntries] = await Promise.all([
      supabaseClient
        .from("library_documents")
        .select("id, title, description, body")
        .order("title", { ascending: true }),
      loadBadgeEntries()
    ]);
    if (error) throw error;
    if (generation !== sessionGeneration) return;
    library.setDocuments(data ?? []);
    badges.setData(badgeEntries);
    loadedNodes.add(nodeId);
    return;
  }

  if (nodeId === "command") {
    await command.load();
    if (generation !== sessionGeneration) return;
    loadedNodes.add(nodeId);
  }
}

async function submitTraceBatch(entries) {
  if (!can("watchtower.record")) throw new Error("Your rank cannot record traces.");
  if (!activeUserId) throw new Error("Your sign-in session has expired. Sign in again and retry.");

  const rows = entries.map((entry) => ({
    target_name: entry.name,
    affiliation: entry.affiliation || null,
    status: entry.status || null,
    trace_count: 1,
    note: entry.note || null,
    sanction: entry.sanction || null,
    fine_amount: entry.sanction === "FINE" ? entry.amount : null,
    recorded_by: activeUserId
  }));

  const { error } = await supabaseClient
    .from("watchtower_trace_submissions")
    .insert(rows);
  if (error) throw error;

  const count = entries.length;
  try {
    await refreshWatchtower();
    return { count, refreshed: true };
  } catch (refreshError) {
    console.error(refreshError);
    return { count, refreshed: false };
  }
}

async function refreshWatchtower() {
  loadedNodes.delete("watchtower");
  await loadNodeData("watchtower");
}

async function runWatchtowerRpc(functionName, args) {
  if (!activeUserId) throw new Error("Your sign-in session has expired. Sign in again and retry.");
  const { error } = await supabaseClient.rpc(functionName, args);
  if (error) throw error;
  try {
    await refreshWatchtower();
  } catch (refreshError) {
    console.error(refreshError);
    throw new Error("Saved, but Watchtower could not refresh. Reopen the node to see the change.");
  }
}

function showNodeError(nodeId, error) {
  const message = `Unable to load this node. ${error.message ?? error}`;
  subNavEl.replaceChildren(document.createTextNode(message));

  if (nodeId === "library") {
    const errorEl = document.createElement("p");
    errorEl.className = "library-error";
    errorEl.textContent = message;
    libraryContentEl.replaceChildren(errorEl);
  }
}

async function renderNode(nodeId) {
  if (!access.nodes.some((node) => node.id === nodeId)) return;

  const requestId = ++nodeRenderRequestId;
  homeBadgeRequestId += 1;
  activeNodeId = nodeId;
  homeViewEl.hidden = true;
  for (const btn of nodeNavEl.querySelectorAll("button[data-nav-id]")) {
    const isCurrent = btn.dataset.navId === nodeId;
    btn.classList.toggle("active", isCurrent);
    btn.setAttribute("aria-current", isCurrent ? "page" : "false");
  }

  for (const [otherId, controller] of Object.entries(nodeControllers)) {
    if (otherId !== nodeId) controller.hide();
  }

  subNavEl.replaceChildren(document.createTextNode("CONNECTING TO NODE…"));
  nodeControllers[nodeId].show();

  try {
    await loadNodeData(nodeId);
    if (requestId !== nodeRenderRequestId) return;
    nodeControllers[nodeId].show();
  } catch (error) {
    if (requestId !== nodeRenderRequestId) return;
    console.error(error);
    showNodeError(nodeId, error);
  }
}

async function activateSession(session) {
  const requestId = ++sessionRequestId;

  if (!session?.user) {
    clearTerminalData();
    activeUserId = undefined;
    showAuthGate("Authenticate with Discord to access your assigned node.", { allowSignIn: true });
    return;
  }

  if (activeUserId !== session.user.id) {
    clearTerminalData();
    activeUserId = session.user.id;
  }

  showAuthGate("Verifying personnel record…", { allowSignOut: true });

  let sessionAccess;
  try {
    sessionAccess = await loadAccess(supabaseClient);
  } catch (error) {
    if (requestId !== sessionRequestId) return;
    console.error(error);
    showAuthGate("Unable to verify your personnel record. Please try again or contact an administrator.", {
      allowSignOut: true
    });
    return;
  }
  if (requestId !== sessionRequestId) return;

  if (!sessionAccess) {
    showAuthGate("Your personnel profile was not found. Contact an administrator.", { allowSignOut: true });
    return;
  }

  access = sessionAccess;

  if (!access.agentName) {
    if (!access.can("profile.rename")) {
      showAuthGate("This profile is read-only. Ask an administrator to set your agent name.", { allowSignOut: true });
      return;
    }
    agentNameInputEl.value = "";
    showAuthGate("Set your in-character agent name to request terminal access.", {
      allowSignOut: true,
      allowAgentNameForm: true
    });
    agentNameInputEl.focus();
    return;
  }

  if (!access.rank) {
    showAuthGate("Your agent name is on file. A rank has not been assigned yet; contact a Section Chief for access.", {
      allowSignOut: true
    });
    return;
  }

  if (!access.nodes.length) {
    showAuthGate("Your rank does not grant terminal access. Contact an administrator.", { allowSignOut: true });
    return;
  }

  authGateEl.hidden = true;
  terminalAppEl.hidden = false;
  showHome();
}

async function saveAgentName(event) {
  event.preventDefault();
  if (!can("profile.rename")) {
    authMessageEl.textContent = "This profile is read-only. Ask an administrator to set your agent name.";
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
  const { error } = await supabaseClient.auth.signInWithOAuth({
    provider: "discord",
    options: { redirectTo }
  });

  if (error) {
    authMessageEl.textContent = `Discord sign-in failed. ${error.message}`;
    signInBtn.disabled = false;
  }
}

async function signOut() {
  if (!supabaseClient) return;
  const { error } = await supabaseClient.auth.signOut();
  if (error) {
    authMessageEl.textContent = `Could not sign out. ${error.message}`;
  }
}

async function init() {
  if (!window.supabase?.createClient) {
    showAuthGate("The Supabase client could not be loaded. Refresh the page and try again.");
    return;
  }

  supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  signInBtn.addEventListener("click", () => void signInWithDiscord());
  authSignOutBtn.addEventListener("click", () => void signOut());
  signOutBtn.addEventListener("click", () => void signOut());
  agentNameFormEl.addEventListener("submit", (event) => void saveAgentName(event));

  supabaseClient.auth.onAuthStateChange((event, session) => {
    if (event === "TOKEN_REFRESHED") return;
    window.setTimeout(() => void activateSession(session), 0);
  });

  const { data, error } = await supabaseClient.auth.getSession();
  if (error) {
    showAuthGate(`Unable to read the sign-in session. ${error.message}`, { allowSignIn: true });
    return;
  }
  await activateSession(data.session);
}

void init();
