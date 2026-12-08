import { getRankTone, loadBadge, loadGatehouseSvg, renderBadgeSvg } from "./badges/badges.js";
import { button, card, compose, flagTags, part, toned } from "./ui/dom.js";
import { getWorldDateLabel, getWorldTimeLabel } from "./rules/dates.js";

export function createHome({ viewEl, getAccess, getController, openNode, loadNode }) {
  const badgeEl = part(viewEl, "badge");
  const gatehouseEl = part(viewEl, "gatehouse");
  const markersEl = part(viewEl, "markers");
  const markers = new Map();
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
    const ctm = gatehouseEl.querySelector("svg")?.getScreenCTM();
    const { left, top } = markersEl.getBoundingClientRect();
    markersEl.style.setProperty("--scale", ctm?.a ?? 1);
    for (const [nodeId, { markerEl }] of markers) {
      const tip = ctm && gatehouseEl.querySelector(`.halo[data-node="${nodeId}"]`)?.dataset.tip;
      markerEl.toggleAttribute("data-anchored", Boolean(tip));
      if (!tip) continue;
      const [x, y] = tip.split(" ");
      markerEl.style.setProperty("--x", `${ctm.a * x + ctm.e - left}px`);
      markerEl.style.setProperty("--y", `${ctm.d * y + ctm.f - top}px`);
    }
  }

  function syncProjection() {
    const lit = new Set([...viewEl.querySelectorAll("[data-node]:is(:hover, :has(:focus-visible))")].map((el) => el.dataset.node));
    for (const el of viewEl.querySelectorAll("[data-node]")) {
      const markerEl = markers.get(el.dataset.node)?.markerEl;
      const states = { locked: !markerEl, busy: markerEl?.ariaBusy === "true", lit: Boolean(markerEl) && lit.has(el.dataset.node) };
      for (const [state, on] of Object.entries(states)) el.toggleAttribute(`data-${state}`, on);
      toned(el, markerEl?.dataset.tone);
    }
  }

  function renderMarker(node) {
    const noticeEl = Object.assign(button("", undefined, "tag"), { hidden: true });
    const markerEl = compose("div", "marker", card({ label: node.code, title: node.title, onClick: () => openNode(node.id) }), noticeEl);
    markerEl.dataset.node = node.id;
    markers.set(node.id, { markerEl, noticeEl });
    return markerEl;
  }

  const setBusy = (nodeId, busy) => { markers.get(nodeId).markerEl.ariaBusy = String(busy); syncProjection(); };

  function settle(nodeId, text, tone, onclick) {
    const { markerEl, noticeEl } = markers.get(nodeId);
    Object.assign(noticeEl, { hidden: !text, textContent: text, onclick });
    for (const node of [markerEl, noticeEl]) toned(node, text && tone);
    setBusy(nodeId, false);
  }

  window.setInterval(() => { if (!viewEl.hidden) tick(); }, 1000);
  for (const type of ["pointerover", "pointerout", "focusin", "focusout"]) viewEl.addEventListener(type, () => requestAnimationFrame(syncProjection));
  gatehouseEl.addEventListener("click", (event) => {
    const nodeId = event.target.closest(".halo")?.dataset.node;
    if (markers.has(nodeId)) openNode(nodeId);
  });
  new ResizeObserver(alignProjection).observe(gatehouseEl);

  return {
    show() {
      const access = getAccess();
      tick();
      renderCredential(access);
      markers.clear();
      markersEl.replaceChildren(...access.nodes.map(renderMarker));
      viewEl.hidden = false;
      Promise.all([renderBadge(access), renderGatehouse()]).catch((error) => console.error("Could not load the home badge or projection", error));
    },
    load: (nodeId) => setBusy(nodeId, true),
    update(nodeId) {
      const pending = getController(nodeId).pending();
      const waiting = pending.reduce((total, { count }) => total + count, 0);
      settle(nodeId, waiting ? `${waiting} pending` : "", "warning", () => openNode(nodeId, pending[0].id));
    },
    fail(nodeId) {
      settle(nodeId, "Could not load · Retry", "danger", (event) => {
        event.target.textContent = "Loading…";
        loadNode(nodeId);
      });
    }
  };
}
