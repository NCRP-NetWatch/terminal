import { NODES, NO_ACCESS, hostOf, loadAccess } from "./access.js";
import { createTerminalClient, reloaded, unwrap } from "./db.js";
import { createAnnouncements } from "./announcements.js";
import { createHome } from "./home.js";
import { createPersonnel } from "./personnel.js";
import { createRoster } from "./roster.js";
import { createPaperwork } from "./ui/paperwork.js";
import { createDialog } from "./ui/dialog.js";
import { createFileViewer } from "./ui/dossier.js";
import { createImages } from "./ui/images.js";
import { createHistory } from "./ui/history.js";
import { linkButton, part, writeTo } from "./ui/dom.js";
import { installPlacement, renderNavButtons } from "./ui/navigation.js";
import { createDocumentFeed, createPlacedDocuments } from "./nodes/collator/documents.js";
import { installIntros, installTips } from "./ui/tips.js";
import { installSopRefs } from "./ui/refs.js";
import { installRails } from "./ui/rails.js";
import { createLists } from "./ui/lists.js";
import { getWorldDateTimeLabel } from "./rules/dates.js";
import { createAcademyNode } from "./nodes/academy/index.js";
import { createBridewellNode } from "./nodes/bridewell/index.js";
import { createCommandNode } from "./nodes/command/index.js";
import { createDepotNode } from "./nodes/depot/index.js";
import { createWatchtowerNode } from "./nodes/watchtower/index.js";

const NODE_FACTORIES = {
  command: createCommandNode,
  watchtower: createWatchtowerNode,
  depot: createDepotNode,
  academy: createAcademyNode,
  bridewell: createBridewellNode
};

const STALE_AFTER = 60_000;
const SHARED_FOR = 30_000;
const READ_ONLY_RECORD = "Your personnel record is read-only. Ask an administrator to set your agent name.";
const restrictionNotice = ({ scope, review_due: due, grounds }) => `Your ${scope.toLowerCase()} is restricted pending review by ${getWorldDateTimeLabel(due)}. ${grounds ? `Grounds: ${grounds}` : "COMMAND will give you the grounds when it is safe to do so."} You may respond, or ask for reconsideration, through COMMAND on a secure channel outside the Terminal. Your rank, flags, and post are unchanged.`;

const $ = (id) => document.getElementById(id);
const authGateEl = $("authGate");
const authMessageEl = $("authMessage");
const signInBtn = $("discordSignIn");
const authSignOutBtn = $("authSignOut");
const agentNameFormEl = $("agentNameForm");
const agentNameInputEl = $("agentNameInput");
const saveAgentNameBtn = $("saveAgentName");
const terminalAppEl = $("terminalApp");
const fullscreenButtons = terminalAppEl.querySelectorAll(".fullscreen");
const homeViewEl = $("homeView");
const nodeNavEl = $("nodeNav");
const subNavEl = $("subNav");
const subnodeNavEl = $("subnodeNav");
const HOSTS = NODES.filter((node) => !node.parent);

let access = NO_ACCESS;
let supabaseClient;

const reads = new Map();
const summaries = new Map();
const parameterizedReads = new Set(["my_access", "roster", "access_history", "armory_log", "config_rows", "datafort_log", "paper_read", "personnel_file", "record_history"]);
const rpc = (name, args) => {
  if (args && !parameterizedReads.has(name)) {
    reads.clear();
    return unwrap(supabaseClient.rpc(name, args)).finally(() => reads.clear());
  }
  const key = args ? JSON.stringify([name, args]) : name;
  const hit = reads.get(key);
  if (hit && !(hit.at < Date.now() - SHARED_FOR)) return hit.request;
  const entry = { request: unwrap(supabaseClient.rpc(name, args)) };
  reads.set(key, entry);
  entry.request.then(() => { if (reads.get(key) === entry) entry.at = name === "my_access" ? 0 : Date.now(); }, () => { if (reads.get(key) === entry) reads.delete(key); });
  return entry.request;
};
rpc.forget = () => reads.clear();
const dialog = createDialog($("dialog"));
function secondaryDialog(id) {
  const el = $("dialog").cloneNode(true);
  el.id = id;
  part(el, "title").id = id + "Title";
  el.setAttribute("aria-labelledby", id + "Title");
  $("dialog").after(el);
  return createDialog(el);
}
const sopPopup = secondaryDialog("sopPopup");
const paperDialog = secondaryDialog("paperDialog");
const files = createFileViewer(secondaryDialog("fileDialog"));
const paperwork = createPaperwork({ dialog: paperDialog, rpc, getAccess: () => access });
const lists = createLists({ dialog, rpc, getAccess: () => access, reload: (list) => reloaded(() => reloadAfterChange(list)) });
const documents = createDocumentFeed(() => supabaseClient);
const images = createImages({ getSupabaseClient: () => supabaseClient, rpc });
installPlacement((rootEl) => [paperwork.placement(rootEl), createPlacedDocuments({ rootEl, template: $("placedDocuments"), dialog, feed: documents, rpc, getAccess: () => access })]);
const nodeContext = {
  lists,
  documents,
  images,
  history: createHistory(rpc),
  paperwork,
  subNavEl,
  subnodeNavEl,
  dialog,
  files,
  activeNodeNames: HOSTS.map((node) => node.label),
  getSupabaseClient: () => supabaseClient,
  rpc,
  getAccess: () => access,
  refreshAccess: () => activateSession({ user: { id: activeUserId } }),
  can: (capability) => access.can(capability),
  clearance: (capability) => access.clearance(capability),
  text: (key, values) => access.text(key, values),
  peer: (id) => nodes[id]?.controller,
  ensure: (id) => isFresh(id) && !loading.has(id) ? Promise.resolve() : loadData(id),
  open: (nodeId, sectionId) => void renderNode(nodeId, sectionId)
};
nodeContext.personnel = createPersonnel({ ...nodeContext, prepare: () => Promise.all([!isFresh("paperwork") && loadData("paperwork", paperwork), images.load()].filter(Boolean)) });
function applyAccess() {
  document.querySelectorAll("[data-text]").forEach((el) => { el.textContent = access.text(el.dataset.text); });
  lists.sync();
}
for (const node of NODES) {
  const viewEl = $(`${node.id}View`);
  viewEl.dataset.title = node.title;
  viewEl.querySelector(":scope > .node-title").textContent = node.label;
}
const nodes = {};
for (const node of HOSTS) {
  const viewEl = $(`${node.id}View`);
  const subnodes = NODES.filter((child) => child.parent === node.id).map(({ id, icon, code, title }) => ({ id, icon, code, label: title, capability: `node.${id}`, node: id }));
  nodes[node.id] = { viewEl, controller: NODE_FACTORIES[node.id]({ ...nodeContext, viewEl, subnodes }) };
}
for (const { controller } of Object.values(nodes)) controller.connect?.();
const controllerOf = (nodeId) => nodeId === hostOf(nodeId) ? nodes[nodeId].controller : nodes[hostOf(nodeId)].controller.subnodes[nodeId];
const home = createHome({ viewEl: homeViewEl, getAccess: nodeContext.getAccess, getController: controllerOf, openNode: (...target) => void renderNode(...target), loadNode: (nodeId) => void loadHomeNode(nodeId), openProfile: () => void nodeContext.personnel.open() });
const announcements = createAnnouncements({ ...nodeContext, rootEl: part(homeViewEl, "announcements") });
const roster = createRoster(nodeContext);
const rosterButton = part(homeViewEl, "roster");
const loadedAt = new Map();
const loading = new Map();
let activeUserId;
let activeNodeId = "home";
let sessionRequestId = 0;
let nodeRenderRequestId = 0;
let sessionGeneration = 0;

const say = writeTo(authMessageEl);

function showAuthGate(message, { signIn = false, signOut = !signIn, agentNameForm = false } = {}) {
  terminalAppEl.hidden = true;
  authGateEl.hidden = false;
  say(message);
  signInBtn.hidden = !signIn;
  authSignOutBtn.hidden = !signOut;
  agentNameFormEl.hidden = !agentNameForm;
}

function hideNodes(exceptId) {
  sopPopup.close();
  paperDialog.close();
  files.close();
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
  access = NO_ACCESS;
  applyAccess();
  reads.clear();
  summaries.clear();
  loadedAt.clear();
  loading.clear();
  documents.reset();
  images.reset();
  paperwork.reset();
  homeViewEl.hidden = true;
  hideNodes();
  for (const { controller } of Object.values(nodes)) controller.reset();
  announcements.reset();
  for (const navEl of [nodeNavEl, subNavEl, subnodeNavEl]) navEl.replaceChildren();
}

function renderNodeNav(activeId) {
  renderNavButtons(nodeNavEl, [{ id: "home", label: "HOME", icon: "gatehouse" }, ...access.nodes.filter((node) => !node.parent).map((node) => ({ ...node, label: node.title }))], {
    activeId,
    onSelect: (nodeId) => nodeId === "home" ? showHome() : void renderNode(nodeId)
  });
}

function showHome() {
  if (!access.userId) return;
  nodeRenderRequestId += 1;
  activeNodeId = "home";
  hideNodes();
  for (const navEl of [subNavEl, subnodeNavEl]) navEl.replaceChildren();
  home.show();
  rosterButton.hidden = !access.can("roster.view");
  announcements.render();
  refreshHome();
}

function refreshHome() {
  for (const node of access.nodes) if (!node.parent) void loadHomeNode(node.id);
  if (access.can("announcements.view") && !isFresh("announcements")) loadData("announcements", announcements).catch(console.error);
}

const isFresh = (id) => Date.now() - loadedAt.get(id) <= STALE_AFTER;

async function loadHomeNode(nodeId) {
  const generation = sessionGeneration;
  const hostId = hostOf(nodeId);
  const countId = `${hostId}:count`;
  const { count } = nodes[hostId].controller;
  if (!count) return home.update(nodeId);
  const update = () => home.update(nodeId, isFresh(hostId) ? undefined : summaries.get(hostId));
  if (loadedAt.has(hostId) || loadedAt.has(countId)) update();
  const busy = loading.get(hostId) ?? loading.get(countId);
  if (!busy && (isFresh(hostId) || isFresh(countId))) return;
  home.load(nodeId);
  try {
    await (busy ?? loadData(countId, { load: async () => {
      const counts = await count();
      if (generation === sessionGeneration) summaries.set(hostId, counts);
    } }));
    if (generation === sessionGeneration) update();
  } catch (error) {
    console.error(error);
    if (generation === sessionGeneration) home.fail(nodeId);
  }
}

function loadData(id, controller = nodes[id].controller) {
  if (loading.has(id)) return loading.get(id);
  const needsDocuments = nodes[id] && access.can("documents.view") && !isFresh("documents");
  const needsForms = nodes[id] && access.can("forms.use") && !isFresh("paperwork");
  const request = Promise.all([controller.load(), needsDocuments && loadData("documents", documents), needsForms && loadData("paperwork", paperwork).catch(console.error)]).then(() => {
    if (loading.get(id) === request) loadedAt.set(id, Date.now());
  }).finally(() => {
    if (loading.get(id) === request) loading.delete(id);
  });
  loading.set(id, request);
  return request;
}

async function reloadAfterChange(list) {
  reads.clear();
  summaries.clear();
  loadedAt.clear();
  if (["post", "classification", "classified", "text"].includes(list.kind)) return activateSession({ user: { id: activeUserId } });
  if (activeNodeId === "home") return refreshHome();
  const requestId = nodeRenderRequestId;
  const nodeId = activeNodeId;
  const previous = loading.get(nodeId);
  if (previous) await previous.catch(console.error);
  if (requestId !== nodeRenderRequestId) return;
  await loadData(nodeId);
  if (requestId === nodeRenderRequestId) nodes[nodeId].controller.show();
}

function refreshIfStale() {
  const editing = document.activeElement?.matches("input:not([type=search]), select, textarea, [contenteditable=true]");
  if (editing || document.hidden || terminalAppEl.hidden) return;
  if (activeNodeId === "home") return refreshHome();
  if (!loadedAt.has(activeNodeId) || isFresh(activeNodeId)) return;
  loadData(activeNodeId).catch(console.error);
}

async function renderNode(nodeId, sectionId) {
  if (!access.nodes.some((node) => node.id === nodeId)) return;

  const requestId = ++nodeRenderRequestId;
  const hostId = hostOf(nodeId);
  const { viewEl, controller } = nodes[hostId];
  activeNodeId = hostId;
  homeViewEl.hidden = true;
  renderNodeNav(hostId);
  hideNodes(hostId);

  viewEl.hidden = false;
  controller.show(...(hostId === nodeId ? [sectionId] : [nodeId, sectionId]));
  if (loadedAt.has(hostId)) return refreshIfStale();

  try {
    await loadData(hostId);
    if (requestId !== nodeRenderRequestId) return;
    controller.show();
  } catch (error) {
    if (requestId !== nodeRenderRequestId) return;
    console.error(error);
    const message = `Could not load ${hostId.toUpperCase()}. ${error.message ?? error}`;
    subNavEl.replaceChildren(message, " ", linkButton("Retry", `Retry loading ${hostId}`, () => void renderNode(nodeId, sectionId)));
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
    sessionAccess = await loadAccess(rpc, verified ? access : null);
  } catch (error) {
    if (requestId !== sessionRequestId) return;
    console.error(error);
    const message = "Could not verify your personnel record. Try again or contact an administrator.";
    return verified ? say(message) : showAuthGate(message);
  }
  if (requestId !== sessionRequestId || (verified && sessionAccess?.signature === access.signature)) return;
  if (verified) clearTerminalData();

  if (!sessionAccess) return showAuthGate("Your personnel record was not found. Contact an administrator.");

  access = sessionAccess;
  applyAccess();

  if (!access.active) return showAuthGate("Your profile is inactive. Contact COMMAND to restore access.");
  if (access.restriction) return showAuthGate(restrictionNotice(access.restriction));
  if (!access.agentName) {
    if (!access.can("profile.rename")) return showAuthGate(READ_ONLY_RECORD);
    agentNameInputEl.value = "";
    showAuthGate("Set your in-character agent name to request Terminal access.", { agentNameForm: true });
    agentNameInputEl.focus();
    return;
  }

  if (!access.rank) return showAuthGate("Your name is on file. Personnel will assign your rank. This screen refreshes automatically.");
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
    if (activeUserId === userId) say("Could not save your agent name. Check your connection and try again.");
    return;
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
  try {
    await unwrap(supabaseClient.auth.signInWithOAuth({ provider: "custom:discord", options: { redirectTo } }));
  } catch (error) {
    say(`Could not sign in with Discord. ${error.message}`);
    signInBtn.disabled = false;
  }
}

async function signOut() {
  try {
    await unwrap(supabaseClient.auth.signOut());
  } catch (error) {
    if (terminalAppEl.hidden) return say(`Could not disconnect. ${error.message}`);
    dialog.open({ kicker: "NCRP // SECURE ACCESS", title: "Disconnect", blocks: [{ type: "facts", items: [{ label: "Could not disconnect", value: error.message, wide: true }] }] });
  }
}

function syncFullscreen() {
  for (const button of fullscreenButtons) Object.assign(button, { hidden: !document.fullscreenEnabled, ariaPressed: String(Boolean(document.fullscreenElement)) });
}

function toggleFullscreen() {
  (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch((error) => console.error("Could not toggle full screen", error));
}

const canReadSop = () => access.nodes.some((node) => node.id === "academy") && access.can("documents.view");

async function openSop(code) {
  if (!canReadSop()) return;
  const current = access;
  const show = (blocks, clearance) => sopPopup.open({ kicker: "STANDARD OPERATING PROCEDURES", title: `SOP ${code}`, blocks, clearance });
  try {
    if (!isFresh("documents")) await loadData("documents", documents);
    if (access !== current || !canReadSop()) return;
    const section = nodes.academy.controller.popup(code);
    if (section) show([{ type: "content", content: section.content }], section.clearance);
    else show([{ type: "facts", items: [{ label: "Section unavailable", value: "This citation has no matching heading in the current SOP." }] }]);
    section?.target.scrollIntoView({ block: "start" });
  } catch (error) {
    if (access === current) show([{ type: "facts", items: [{ label: "Could not load SOP", value: error.message }] }]);
  }
}

async function init() {
  if (!window.supabase?.createClient) return showAuthGate("The Supabase client could not be loaded. Refresh the page and try again.", { signOut: false });

  supabaseClient = createTerminalClient(window.supabase);
  installSopRefs(document.body, canReadSop);
  installTips();
  installIntros(document, { refs: canReadSop });
  document.addEventListener("sop-ref", (event) => void openSop(event.detail));
  installRails();
  signInBtn.addEventListener("click", () => void signInWithDiscord());
  for (const signOutButton of [authSignOutBtn, ...terminalAppEl.querySelectorAll(".disconnect")]) signOutButton.addEventListener("click", () => void signOut());
  for (const fullscreenButton of fullscreenButtons) fullscreenButton.addEventListener("click", toggleFullscreen);
  rosterButton.addEventListener("click", () => void roster.open(rosterButton));
  document.addEventListener("fullscreenchange", syncFullscreen);
  syncFullscreen();
  for (const nav of [subNavEl, subnodeNavEl]) nav.addEventListener("click", refreshIfStale);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && activeUserId) void nodeContext.refreshAccess();
    refreshIfStale();
  });
  window.setInterval(() => {
    if (activeUserId && !document.hidden) void nodeContext.refreshAccess();
  }, 30_000);
  agentNameFormEl.addEventListener("submit", (event) => void saveAgentName(event));

  let authEventId = 0;
  supabaseClient.auth.onAuthStateChange((event, session) => {
    if (event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED") return;
    const id = ++authEventId;
    window.setTimeout(() => { if (id === authEventId) void activateSession(session); }, 0);
  });

  let data;
  try {
    data = await unwrap(supabaseClient.auth.getSession());
  } catch (error) {
    if (!authEventId) showAuthGate(`Could not read the sign-in session. ${error.message}`, { signIn: true });
    return;
  }
  if (!authEventId) await activateSession(data.session);
}

void init();
