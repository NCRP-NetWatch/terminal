import { NODES, NO_ACCESS, hostOf, loadAccess } from "./access.js";
import { createBatch, createTerminalClient, reloaded, unwrap } from "./db.js";
import { createAnnouncements } from "./announcements.js";
import { createDtools } from "./dtools.js";
import { createHome } from "./home.js";
import { createLocate } from "./locate.js";
import { createMaintenance } from "./maintenance.js";
import { createNavigation } from "./navigation.js";
import { createPersonnel } from "./personnel.js";
import { createRoster } from "./roster.js";
import { installBackground } from "./ui/background.js";
import { createPaperwork } from "./ui/paperwork.js";
import { createDialog, noticeBlock } from "./ui/dialog.js";
import { createFileViewer } from "./ui/dossier.js";
import { createImages } from "./ui/images.js";
import { createHistory } from "./ui/history.js";
import { linkButton, part, writeTo } from "./ui/dom.js";
import { installClassification } from "./ui/classification.js";
import { installShell } from "./ui/navigation.js";
import { createDocumentFeed, createPlacedDocuments } from "./nodes/collator/documents.js";
import { editTemplate } from "./nodes/collator/form-editor.js";
import { installIntros, installTips } from "./ui/tips.js";
import { syncGuides } from "./ui/pages.js";
import { installRefs } from "./ui/refs.js";
import { installRails } from "./ui/rails.js";
import { drawSection } from "./ui/sections.js";
import { createLists } from "./ui/lists.js";
import { affects } from "./rules/changes.js";
import { getWorldDateTimeLabel } from "./rules/dates.js";
import { paperCode } from "./rules/paperwork.js";
import { recordCode } from "./rules/format.js";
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
const COUNTS = "home_pending";
const RECOUNT_AFTER = 300;
const WARM_AFTER = 1_500;
const READ_ONLY_RECORD = "Your personnel record is read-only. COMMAND must set your agent name.";
const restrictionNotice = ({ scope, review_due: due, grounds }) => `Your ${scope.toLowerCase()} is restricted pending review by ${getWorldDateTimeLabel(due)}. ${grounds ? `Grounds: ${grounds}` : "The grounds are withheld and will be given when the risk has passed (SOP F.4.1)."} You may answer, or request reconsideration, through COMMAND on a secure channel outside the Terminal. The suspension decides nothing about guilt, and you keep your rank, flags, and post (SOP F.4.1).`;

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
const noticeEl = $("pageNotice");
const HOSTS = NODES.filter((node) => !node.parent);

let access = NO_ACCESS;
let supabaseClient;

const reads = new Map();
const loadedAt = new Map();
const loading = new Map();
const pageReads = new Map();
const tracing = new Set();
const track = (...names) => { for (const trace of tracing) for (const name of names) if (name !== COUNTS) trace.add(name); };
const table = (name) => {
  track(name);
  return supabaseClient.from(name);
};
const parameterizedReads = new Set(["my_access", "roster", "access_history", "armory_log", "config_rows", "datafort_log", "paper_read", "personnel_file", "record_history", "warren_record", "warren_linkable"]);
const shared = (name, key, run) => {
  track(name);
  const hit = reads.get(key);
  if (hit && !(hit.at < Date.now() - SHARED_FOR)) return hit.request;
  const entry = { name, request: run() };
  reads.set(key, entry);
  entry.request.then(() => { if (reads.get(key) === entry) entry.at = name === "my_access" ? 0 : Date.now(); }, () => { if (reads.get(key) === entry) reads.delete(key); });
  return entry.request;
};
const readTogether = createBatch((list) => unwrap(supabaseClient.rpc("terminal_reads", { p_reads: list })));
const readRows = (name, columns) => shared(name, `${name}(${columns})`, () => readTogether({ name, columns: columns.split(", ") }));
const rpc = (name, args) => {
  if (!args) return shared(name, name, () => readTogether({ name }));
  if (parameterizedReads.has(name)) return shared(name, JSON.stringify([name, args]), () => unwrap(supabaseClient.rpc(name, args)));
  rpc.changed(name);
  return unwrap(supabaseClient.rpc(name, args)).finally(() => { rpc.changed(name); recount(); });
};
rpc.changed = (write) => {
  for (const [key, { name }] of reads) if (affects(write, name)) reads.delete(key);
  for (const [page, names] of pageReads) if (loadedAt.has(page) && [...names].some((name) => affects(write, name))) loadedAt.set(page, 0);
};
terminalAppEl.querySelectorAll("[data-heading]").forEach(drawSection);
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
const guideDialog = secondaryDialog("guideDialog");
const paperDialog = secondaryDialog("paperDialog");
const files = createFileViewer(secondaryDialog("fileDialog"));
const paperwork = createPaperwork({ dialog: paperDialog, rpc, getAccess: () => access, editTemplate });
const lists = createLists({ dialog, rpc, getAccess: () => access, reload: (list) => reloaded(() => reloadAfterChange(list)) });
const documents = createDocumentFeed(() => supabaseClient);
const manuals = createDocumentFeed(() => supabaseClient, true);
const images = createImages({ getSupabaseClient: () => supabaseClient, rpc });
installShell({
  placed: (rootEl) => [paperwork.placement(rootEl), createPlacedDocuments({ rootEl, dialog, feed: documents, rpc, getAccess: () => access })],
  changed: () => navigation.changed()
});
const nodeContext = {
  lists,
  documents,
  manuals: { feed: manuals, prepare: () => Promise.all([sharedAtHand("images", images), sharedAtHand("manuals", manuals)]), guideDialog },
  images,
  history: createHistory(rpc),
  paperwork,
  dialog,
  files,
  activeNodeNames: HOSTS.map((node) => node.label),
  table,
  readRows,
  rpc,
  getAccess: () => access,
  refreshAccess: () => activateSession({ user: { id: activeUserId } }),
  can: (capability) => access.can(capability),
  sees: (capability) => access.sees(capability),
  clearance: (capability) => access.clearance(capability),
  text: (key, values) => access.text(key, values),
  peer: (id) => nodes[id]?.controller,
  pendingIn: (nodeId) => pendingCounts[nodeId],
  async ensure(id, section) {
    const page = pageKey(id, section);
    if (!isFresh(page)) await loadPage(id, section);
    track(...pageReads.get(page) ?? []);
  },
  atHand: (id, section) => atHand(pageKey(id, section), () => nodeContext.ensure(id, section)),
  open: (...target) => void navigation.follow(placeOf(...target)),
  openRecord: (key, ...target) => void navigation.follow(placeOf(...target), key)
};
const fromIntel = (find, show, missing, waiting) => async (id) => {
  const { intel } = nodes.watchtower.controller;
  const look = async () => {
    await nodeContext.atHand("watchtower", "main");
    const held = find(intel, Number(id));
    if (held) return held;
    await loading.get(pageKey("watchtower", "main"));
    const record = find(intel, Number(id));
    if (!record) throw new Error(missing);
    return record;
  };
  const record = await (waiting ? files.wait(waiting, look()) : look());
  if (record) show(intel, record);
};
nodeContext.openTarget = fromIntel((intel, id) => intel.findTargetById(id), (intel, target) => intel.openTarget(target), "This target file is no longer on record.", { kicker: "WATCHTOWER // TARGET FILE", title: "Target file" });
nodeContext.openGroup = fromIntel((intel, id) => intel.groupById(id), (intel, group) => intel.openGroup(group), "This organization is no longer on file.", { kicker: "WATCHTOWER // ORGANIZATION FILE", title: "Organization file" });
nodeContext.openCase = fromIntel((intel, id) => intel.findCase(id) ?? intel.readCase(id), (intel, { id }) => intel.openCase(id), "This case is not open to you.");
nodeContext.personnel = createPersonnel({ ...nodeContext, prepare() {
  void sharedAtHand("paperwork", paperwork).catch(console.error);
  return sharedAtHand("images", images);
} });
function applyAccess() {
  document.querySelectorAll("[data-text]").forEach((el) => { el.textContent = access.text(el.dataset.text); });
  lists.sync();
  syncGuides(canReadSop(), (el) => void nodes.academy.controller.guide(el));
}
for (const node of NODES) {
  const viewEl = $(`${node.id}View`);
  viewEl.dataset.title = node.title;
  viewEl.querySelector(":scope > .node-title").textContent = node.label;
}
const nodes = {};
for (const node of HOSTS) {
  const viewEl = $(`${node.id}View`);
  const subnodes = NODES.filter((child) => child.parent === node.id).map(({ id, icon, code, title, restricted }) => ({ id, icon, code, label: title, restricted, capability: `node.${id}`, node: id, inner: true }));
  nodes[node.id] = { viewEl, controller: NODE_FACTORIES[node.id]({ ...nodeContext, viewEl, subnodes }) };
}
for (const { controller } of Object.values(nodes)) controller.connect?.();
const controllerOf = (nodeId) => nodeId === hostOf(nodeId) ? nodes[nodeId].controller : nodes[hostOf(nodeId)].controller.subnodes[nodeId];
const placeOf = (nodeId, ...path) => nodeId === hostOf(nodeId) ? [nodeId, ...path] : [hostOf(nodeId), nodeId, ...path];
const navigation = createNavigation({
  barEl: $("nodeNav"), indexEl: $("nodeIndex"), trailEl: $("trail"), files,
  getNodes: () => access.nodes,
  getActive: () => activeNodeId,
  getHolder: () => `${access.userId}:${access.signature}`,
  navOf: (nodeId) => nodes[nodeId]?.controller.nav,
  render: (nodeId, ...path) => nodeId === "home" ? showHome() : renderNode(nodeId, ...path),
  isReady: () => Boolean(access.userId) && !terminalAppEl.hidden,
  canMarkRead: () => !access.can("oversight"),
  markRead
});
const openPlace = (...target) => navigation.visit(placeOf(...target));
const home = createHome({ viewEl: homeViewEl, getAccess: nodeContext.getAccess, getController: controllerOf, openNode: (...target) => void openPlace(...target), reload: () => void loadHome(), openProfile: () => void nodeContext.personnel.open(), markRead });
paperwork.listen(() => { if (activeNodeId === "home" && loadedAt.has("home")) void loadHome(); });
const announcements = createAnnouncements({ ...nodeContext, rootEl: part(homeViewEl, "announcements") });
const roster = createRoster(nodeContext);
const rosterButton = part(homeViewEl, "roster");
const maintenance = createMaintenance({ screenEl: $("maintenance"), stripEl: $("maintenanceStrip"), buttonEl: part(homeViewEl, "dtools"), dialog, rpc });
const dtools = createDtools({ buttonEl: part(homeViewEl, "dtools"), editingEls: terminalAppEl.querySelectorAll("[data-part=staff-editing]"), maintenanceEl: $("maintenanceStrip"), stripEl: $("viewStrip"), dialog, maintenance, getAccess: nodeContext.getAccess, refresh: () => { reads.clear(); return nodeContext.refreshAccess(); } });
let pendingCounts = {};
let activeUserId;
let activeNodeId = "home";
let sessionRequestId = 0;
let nodeRenderRequestId = 0;
let sessionGeneration = 0;
let countsRequestId = 0;
let recountTimer;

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
  locate.close();
  sopPopup.close();
  guideDialog.close();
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
  countsRequestId += 1;
  nodeRenderRequestId += 1;
  access = NO_ACCESS;
  applyAccess();
  pendingCounts = {};
  reads.clear();
  loadedAt.clear();
  loading.clear();
  pageReads.clear();
  documents.reset();
  manuals.reset();
  images.reset();
  paperwork.reset();
  locate.reset();
  homeViewEl.hidden = true;
  hideNodes();
  for (const { controller } of Object.values(nodes)) controller.reset();
  announcements.reset();
  navigation.clear();
}

function showHome() {
  nodeRenderRequestId += 1;
  activeNodeId = "home";
  hideNodes();
  noticeEl.replaceChildren();
  home.show();
  rosterButton.hidden = !access.can("roster.view");
  announcements.render();
  refreshHome();
}

function refreshHome() {
  void loadHome();
  if (access.can("announcements.view")) loadShared("announcements", announcements).catch(console.error);
}

const isFresh = (id) => Date.now() - loadedAt.get(id) <= STALE_AFTER;

async function loadCounts() {
  const id = ++countsRequestId;
  const counts = await rpc(COUNTS);
  if (id !== countsRequestId) return;
  pendingCounts = counts;
  navigation.changed();
}

const reloadCounts = () => activeNodeId === "home" ? loadHome() : loadCounts().catch(console.error);

function recount() {
  clearTimeout(recountTimer);
  recountTimer = setTimeout(reloadCounts, RECOUNT_AFTER);
}

async function markRead(...places) {
  await rpc("mark_read", { p_items: Object.fromEntries(Object.entries(pendingCounts.items).filter(([item]) => places.some((place) => item.startsWith(`${place}/`)))) });
  await reloadCounts();
}

async function loadHome() {
  const generation = sessionGeneration;
  const hosts = access.nodes.filter((node) => !node.parent);
  if (!isFresh("home")) for (const { id } of hosts) home.load(id);
  try {
    await loadCounts();
    if (generation !== sessionGeneration) return;
    loadedAt.set("home", Date.now());
    for (const { id } of hosts) home.update(id, pendingCounts);
    home.summon(pendingCounts.conduct);
  } catch (error) {
    if (generation !== sessionGeneration) return;
    console.error(error);
    for (const { id } of hosts) home.fail(id);
  }
}

function loadOnce(key, run) {
  if (loading.has(key)) return loading.get(key);
  const request = run().then(() => {
    if (loading.get(key) === request) loadedAt.set(key, Date.now());
  }).finally(() => {
    if (loading.get(key) === request) loading.delete(key);
  });
  loading.set(key, request);
  return request;
}

const loadShared = (key, source) => isFresh(key) ? Promise.resolve() : loadOnce(key, () => source.load());
const atHand = (key, load) => {
  const request = load();
  if (!loadedAt.get(key)) return request;
  request.catch(console.error);
  return Promise.resolve();
};
const sharedAtHand = (key, source) => atHand(key, () => loadShared(key, source));
const pageKey = (nodeId, section = nodes[nodeId].controller.section) => `${nodeId}/${section ?? ""}`;
const loadPage = (nodeId, section = nodes[nodeId].controller.section) => loadOnce(pageKey(nodeId, section), () => {
  const trace = new Set();
  tracing.add(trace);
  pageReads.set(pageKey(nodeId, section), trace);
  void loadCounts().catch(console.error);
  return Promise.all([
    nodes[nodeId].controller.load(section),
    access.can("documents.view") && sharedAtHand("documents", documents),
    access.can("forms.use") && sharedAtHand("paperwork", paperwork).catch(console.error)
  ]).finally(() => tracing.delete(trace));
});

async function reloadAfterChange(list) {
  reads.clear();
  loadedAt.clear();
  if (["post", "classification", "classified", "text"].includes(list.kind)) return activateSession({ user: { id: activeUserId } });
  if (activeNodeId === "home") return refreshHome();
  const requestId = nodeRenderRequestId;
  const nodeId = activeNodeId;
  await loading.get(pageKey(nodeId))?.catch(console.error);
  if (requestId !== nodeRenderRequestId) return;
  await loadPage(nodeId);
  if (requestId === nodeRenderRequestId) nodes[nodeId].controller.nav.show();
}

function refreshIfStale() {
  const editing = document.activeElement?.matches("input:not([type=search]), select, textarea, [contenteditable=true]");
  if (editing || document.hidden || terminalAppEl.hidden || maintenance.locked) return;
  if (activeNodeId === "home") return refreshHome();
  const key = pageKey(activeNodeId);
  if (loadedAt.has(key) && !isFresh(key)) loadPage(activeNodeId).catch(console.error);
}

function refreshAll() {
  reads.clear();
  for (const page of loadedAt.keys()) loadedAt.set(page, 0);
  refreshIfStale();
}

async function openPage() {
  const nodeId = activeNodeId;
  const key = pageKey(nodeId);
  const { viewEl, controller } = nodes[nodeId];
  viewEl.removeAttribute("data-failed");
  noticeEl.replaceChildren();
  if (loadedAt.has(key)) return refreshIfStale();

  const requestId = nodeRenderRequestId;
  const left = () => requestId !== nodeRenderRequestId || key !== pageKey(nodeId);
  try {
    await loadPage(nodeId);
    if (!left()) controller.nav.show();
  } catch (error) {
    if (left()) return;
    console.error(error);
    viewEl.setAttribute("data-failed", "");
    noticeEl.replaceChildren(`Could not load ${nodeId.toUpperCase()}. ${error.message ?? error}`, " ", linkButton("Retry", `Retry loading ${nodeId}`, () => { controller.nav.show(); void openPage(); }));
  }
}

function renderNode(nodeId, ...path) {
  nodeRenderRequestId += 1;
  const { viewEl, controller } = nodes[nodeId];
  activeNodeId = nodeId;
  homeViewEl.hidden = true;
  hideNodes(nodeId);
  viewEl.hidden = false;
  controller.nav.show(...path);
  return openPage();
}

async function activateSession(session) {
  const requestId = ++sessionRequestId;

  if (!session?.user) {
    clearTerminalData();
    activeUserId = undefined;
    maintenance.update(null);
    dtools.sync(access);
    navigation.forget();
    return showAuthGate("Authenticate with Discord to access the NetWatch Terminal.", { signIn: true });
  }

  if (activeUserId !== session.user.id) {
    clearTerminalData();
    activeUserId = session.user.id;
  }

  const verified = access.userId === session.user.id;
  if (!verified) showAuthGate("Verifying personnel record…");

  let loaded;
  try {
    loaded = await loadAccess(rpc, verified ? access : null);
  } catch (error) {
    if (requestId !== sessionRequestId) return;
    console.error(error);
    const message = "Could not verify your personnel record. Try again or contact an administrator.";
    return verified ? say(message) : showAuthGate(message);
  }
  if (requestId !== sessionRequestId) return;
  const { access: sessionAccess, maintenance: since } = loaded;
  const reopened = maintenance.locked;
  if (maintenance.update(sessionAccess?.view ? null : since, sessionAccess?.can("maintenance.control"))) return verified || showAuthGate("The Terminal is under maintenance.");
  if (verified && sessionAccess?.signature === access.signature) return reopened && refreshAll();
  if (verified) clearTerminalData();

  if (!sessionAccess) return showAuthGate("Your personnel record was not found. Contact an administrator.");

  access = sessionAccess;
  dtools.sync(access);
  applyAccess();

  if (!access.active) return showAuthGate("Your profile is inactive. Only COMMAND may restore access (SOP F.4.3).");
  if (access.restriction) return showAuthGate(restrictionNotice(access.restriction));
  if (!access.agentName) {
    if (!access.can("profile.rename")) return showAuthGate(READ_ONLY_RECORD);
    agentNameInputEl.value = "";
    showAuthGate("Set your in-character agent name to request Terminal access.", { agentNameForm: true });
    agentNameInputEl.focus();
    return;
  }

  if (!access.rank) return showAuthGate("Your name is on file and awaits a rank from COMMAND. This screen refreshes automatically.");
  if (!access.nodes.length) return showAuthGate("Your rank does not grant Terminal access. Contact an administrator.");

  authGateEl.hidden = true;
  terminalAppEl.hidden = false;
  navigation.restore();
  setTimeout(warmUp, WARM_AFTER);
}

function warmUp() {
  if (terminalAppEl.hidden) return;
  if (access.can("documents.view")) loadShared("documents", documents).catch(console.error);
  if (access.can("forms.use")) loadShared("paperwork", paperwork).catch(console.error);
  import("./ui/editor.js").then(({ loadQuill }) => loadQuill()).catch(console.error);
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
    dialog.open({ kicker: "NCRP // SECURE ACCESS", title: "Disconnect", blocks: [noticeBlock("Could not disconnect", error.message)] });
  }
}

function syncFullscreen() {
  for (const button of fullscreenButtons) Object.assign(button, { hidden: !document.fullscreenEnabled, ariaPressed: String(Boolean(document.fullscreenElement)) });
}

function toggleFullscreen() {
  (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch((error) => console.error("Could not toggle full screen", error));
}

const canReadSop = () => access.nodes.some((node) => node.id === "academy") && access.can("documents.view");

const pageOf = (node) => ({ label, intro, within = node.title, path, starts }) => ({
  title: label, code: within, detail: intro, open: () => openPlace(node.id, ...path),
  actions: starts.filter(({ capability }) => access.can(capability) && !access.can("oversight")).map((action) => ({ title: action.label, code: within, detail: label, open: async () => { await openPlace(node.id, ...path); action.run(); } }))
});
const pagesOf = (node) => node.restricted ? [{ title: node.title, code: hostOf(node.id).toUpperCase(), actions: [], open: () => openPlace(node.id) }] : controllerOf(node.id).nav.pages().map(pageOf(node));
const ownPost = ({ id }) => [access.homeNode, access.subnodeAssignment].indexOf(id);
const sourcesNow = () => [
  ...access.nodes.filter((node) => !node.parent).flatMap(({ id }) => (nodes[id].controller.finds ?? []).map((source) => ({ ...source, node: id }))),
  { label: "Filed documents", capability: "forms.use", load: () => loadShared("paperwork", paperwork), list: () => paperwork.records().filter((row) => !row.held).map((row) => ({ title: row.title, code: paperCode(row.id), detail: [row.context, row.author.name].filter(Boolean).join(" · "), open: () => paperwork.read(row) })) },
  { label: "Documents", capability: "node.collator", load: () => loadShared("documents", documents), list: () => documents.all().map((doc) => ({ title: doc.title, code: recordCode(doc.letterhead ? "LTR" : "DOC", doc.id), detail: doc.description, open: () => nodes.command.controller.openDocument(doc) })) }
].filter(({ capability }) => [capability].flat().some(access.sees));
const locate = createLocate({
  dialog: secondaryDialog("locateDialog"),
  getPages: () => access.nodes.toSorted((a, b) => ownPost(b) - ownPost(a)).flatMap(pagesOf),
  getForms: () => access.can("oversight") ? [] : paperwork.startable(),
  getSources: sourcesNow,
  prepare: async () => access.can("forms.use") && loadShared("paperwork", paperwork),
  load: (source) => source.load?.() ?? nodeContext.ensure(source.node, source.section)
});

const canReadDirective = () => access.can("node.warren");
const SOP = { name: "SOP", kicker: "STANDARD OPERATING PROCEDURES", canRead: canReadSop, find: async (code) => { await sharedAtHand("documents", documents); return nodes.academy.controller.popup(code); } };
const DIRECTIVE = { name: "Directive", kicker: "WARREN", canRead: canReadDirective, find: async (code) => { await nodeContext.atHand("watchtower", "warren"); return controllerOf("warren").popup(code); } };

async function openRef(code) {
  const { name, kicker, canRead, find } = /^\d/.test(code) ? DIRECTIVE : SOP;
  if (!canRead()) return;
  const current = access;
  const shown = await sopPopup.openWhen({ kicker, title: `${name} ${code}` }, find(code), (section) => {
    if (access !== current || !canRead()) return null;
    if (!section) return { blocks: [noticeBlock("Section unavailable", `This citation has no matching heading in the current ${name}.`)] };
    return { blocks: [{ type: "content", content: section.content }], clearance: section.clearance, target: section.target };
  }, `Could not load ${name}`);
  shown?.target?.scrollIntoView({ block: "start" });
}

async function init() {
  if (!window.supabase?.createClient) return showAuthGate("The Supabase client could not be loaded. Refresh the page and try again.", { signOut: false });

  supabaseClient = createTerminalClient(window.supabase, () => dtools.view);
  installRefs(document.body, { sop: canReadSop, directive: canReadDirective });
  installTips();
  installClassification({ dialog: secondaryDialog("classificationDialog"), rpc, getAccess: () => access });
  installIntros(canReadSop);
  document.addEventListener("sop-ref", (event) => void openRef(event.detail));
  installRails();
  signInBtn.addEventListener("click", () => void signInWithDiscord());
  for (const signOutButton of [authSignOutBtn, ...document.querySelectorAll(".disconnect")]) signOutButton.addEventListener("click", () => void signOut());
  installBackground(terminalAppEl.querySelectorAll(".background-button"));
  for (const fullscreenButton of fullscreenButtons) fullscreenButton.addEventListener("click", toggleFullscreen);
  rosterButton.addEventListener("click", () => void roster.open());
  document.addEventListener("fullscreenchange", syncFullscreen);
  syncFullscreen();
  for (const button of document.querySelectorAll(".locate-button")) button.addEventListener("click", locate.open);
  document.addEventListener("keydown", (event) => {
    if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey) || terminalAppEl.hidden || document.querySelector("dialog[open]")) return;
    event.preventDefault();
    locate.open();
  });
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
