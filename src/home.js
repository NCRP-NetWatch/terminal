import { getRankTone, loadBadge, loadGatehouseSvg, renderBadgeSvg } from "./badges/badges.js";
import { button, card, compose, element, flagTags, part, toned } from "./ui/dom.js";
import { getWorldDateLabel, getWorldTimeLabel } from "./rules/dates.js";

export function createHome({ viewEl, getAccess, getController, openNode, loadNode }) {
  const badgeEl = part(viewEl, "badge");
  const gatehouseEl = part(viewEl, "gatehouse");
  const shaftsEl = part(viewEl, "shafts");
  const shafts = new Map();
  const write = (name, text) => { part(viewEl, name).textContent = text; };

  function tick() {
    const now = new Date().toISOString();
    write("time", getWorldTimeLabel(now));
    write("date", getWorldDateLabel(now));
  }

  function renderCredential(access) {
    write("rank", access.rank);
    write("name", access.agentName);
    toned(part(viewEl, "title"), getRankTone(access.rankKey));
    part(viewEl, "flags").replaceChildren(...(access.flags.length ? [flagTags(access.flags)] : []));
  }

  async function renderBadge(access) {
    badgeEl.hidden = true;
    const badge = access.rankKey && await loadBadge(access.rankKey);
    if (!badge || access !== getAccess()) return;
    badgeEl.innerHTML = renderBadgeSvg(badge.svgText, { "[AGENT NAME]": access.agentName });
    badgeEl.setAttribute("aria-label", `${access.rank} badge for ${access.agentName}`);
    badgeEl.hidden = false;
  }

  async function renderGatehouse() {
    try {
      if (!gatehouseEl.childElementCount) gatehouseEl.innerHTML = await loadGatehouseSvg();
    } finally {
      syncProjection();
      alignProjection();
    }
  }

  function alignProjection() {
    if (viewEl.hidden) return;
    const { left, width, bottom } = gatehouseEl.getBoundingClientRect();
    const svg = gatehouseEl.querySelector("svg");
    if (svg) { const { d, f } = svg.getScreenCTM(); gatehouseEl.parentElement.style.setProperty("--horizon", `${bottom - d * svg.dataset.horizon - f}px`); }
    for (const [nodeId, { shaft }] of shafts) {
      const port = gatehouseEl.querySelector(`.link[data-node="${nodeId}"] .port`)?.getBoundingClientRect() ?? { left, width };
      const head = shaft.getBoundingClientRect();
      const reach = port.left + port.width / 2 - head.left - head.width / 2;
      shaft.style.setProperty("--reach", `${reach}px`);
      shaft.dataset.side = Math.abs(reach) < 24 ? 0 : -Math.sign(reach);
    }
  }

  function syncProjection() {
    for (const sceneEl of gatehouseEl.querySelectorAll("[data-node]")) {
      const shaft = shafts.get(sceneEl.dataset.node)?.shaft;
      const states = { locked: !shaft, busy: shaft?.ariaBusy === "true", lit: Boolean(shaft?.matches(":has(:hover, :focus-visible)")) };
      for (const [state, on] of Object.entries(states)) sceneEl.toggleAttribute(`data-${state}`, on);
      toned(sceneEl, shaft?.dataset.tone);
    }
  }

  function renderFloor(node, { id, icon, label }) {
    const title = element("strong", "", label);
    title.dataset.icon = icon;
    const floorEl = button("", () => openNode(node.id, id), "pick");
    floorEl.append(title, element("span", "slot-count"));
    return floorEl;
  }

  function renderShaft(node, index, { length }) {
    const offset = index - (length - 1) / 2;
    const noticeEl = Object.assign(button("", undefined, "tag"), { hidden: true });
    const floorEls = getController(node.id).floors().map((floor) => renderFloor(node, floor));
    const headEl = card({ icon: node.icon, label: node.code, title: node.title, onClick: () => openNode(node.id) });
    const shaft = compose("section", "shaft", noticeEl, headEl, compose("ol", "floors", ...floorEls.map((floorEl) => element("li", "", floorEl))));
    shaft.setAttribute("aria-label", node.label);
    shaft.style.setProperty("--offset", Math.abs(offset));
    shafts.set(node.id, { shaft, noticeEl, floorEls });
    return shaft;
  }

  function setNotice({ shaft, noticeEl }, text, tone, onclick) {
    Object.assign(noticeEl, { hidden: !text, textContent: text, onclick });
    for (const node of [shaft, noticeEl]) toned(node, text && tone);
  }

  const setBusy = (nodeId, busy) => { shafts.get(nodeId).shaft.ariaBusy = String(busy); syncProjection(); };

  window.setInterval(() => { if (!viewEl.hidden) tick(); }, 1000);
  for (const type of ["pointerover", "pointerout", "focusin", "focusout"]) shaftsEl.addEventListener(type, () => requestAnimationFrame(syncProjection));
  const resizes = new ResizeObserver(alignProjection);
  for (const el of [gatehouseEl, shaftsEl]) resizes.observe(el);

  return {
    show() {
      const access = getAccess();
      tick();
      renderCredential(access);
      shafts.clear();
      shaftsEl.replaceChildren(...access.nodes.map(renderShaft));
      viewEl.hidden = false;
      Promise.all([renderBadge(access), renderGatehouse()]).catch((error) => console.error("Could not load the home badge or projection", error));
    },
    load: (nodeId) => setBusy(nodeId, true),
    update(nodeId) {
      const entry = shafts.get(nodeId);
      const floors = getController(nodeId).floors();
      const waiting = floors.reduce((total, floor) => total + floor.waiting, 0);
      floors.forEach(({ reading: [label, value] = [], waiting: count }, index) => {
        const floorEl = entry.floorEls[index];
        floorEl.lastChild.replaceChildren(...(label ? [element("b", "", value), element("span", "data-label", label)] : []));
        toned(floorEl, count && "warning");
      });
      setNotice(entry, waiting ? `${waiting} pending` : "", "warning", () => openNode(nodeId, floors.find((floor) => floor.waiting).id));
      setBusy(nodeId, false);
    },
    fail(nodeId) {
      setNotice(shafts.get(nodeId), "Could not load · Retry", "danger", (event) => {
        event.target.textContent = "Loading…";
        loadNode(nodeId);
      });
      setBusy(nodeId, false);
    }
  };
}
