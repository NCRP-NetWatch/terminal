import { hostOf } from "./access.js";
import { getRankTone, loadBadge, loadGatehouseSvg, renderBadgeSvg } from "./badges/badges.js";
import { button, card, compose, flagTags, part, toned } from "./ui/dom.js";
import { getWorldDateLabel, getWorldTimeLabel } from "./rules/dates.js";
import { sumOf } from "./rules/format.js";

const GAP = 6;
const moved = (rect, dx, lift) => new DOMRect(rect.x + dx, rect.y - lift, rect.width, rect.height);
const apart = (a, b) => a.right + GAP <= b.left || b.right + GAP <= a.left || a.bottom + GAP <= b.top || b.bottom + GAP <= a.top;

export function createHome({ viewEl, getAccess, getController, openNode, loadNode }) {
  const badgeEl = part(viewEl, "badge");
  const gatehouseEl = part(viewEl, "gatehouse");
  const markersEl = part(viewEl, "markers");
  const markers = new Map();
  const resized = new ResizeObserver(alignProjection);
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
    for (const markerEl of markersEl.children) {
      const tip = ctm && gatehouseEl.querySelector(`.halo[data-node="${markerEl.dataset.node}"]`)?.dataset.tip;
      markerEl.toggleAttribute("data-anchored", Boolean(tip));
      for (const key of ["--shift", "--lift"]) markerEl.style.removeProperty(key);
      if (!tip) continue;
      const [x, y] = tip.split(" ");
      markerEl.style.setProperty("--x", `${ctm.a * x + ctm.e - left}px`);
      markerEl.style.setProperty("--y", `${ctm.d * y + ctm.f - top}px`);
    }
    spreadMarkers();
  }

  function spreadMarkers() {
    const bounds = markersEl.getBoundingClientRect();
    const hud = [...viewEl.querySelectorAll(".credential, .bulletin")].map((el) => el.getBoundingClientRect());
    const signs = [...markersEl.querySelectorAll("[data-anchored]")].map((el) => [el, el.getBoundingClientRect()]).sort(([, a], [, b]) => b.bottom - a.bottom);
    const layout = (weight) => signs.reduce((placed, [, rect]) => {
      const spot = (step) => {
        const shift = step * rect.width / 4;
        let lift = 0;
        for (let blocker; (blocker = placed.find(({ box }) => !apart(moved(rect, shift, lift), box)));) lift = rect.bottom - blocker.box.top + GAP;
        const box = moved(rect, shift, lift);
        const out = box.left < bounds.left || box.right > bounds.right || hud.some((other) => !apart(box, other));
        return { shift, lift, box, out, cost: out * bounds.height + weight * lift + Math.abs(shift) };
      };
      return [...placed, [0, -1, 1, -2, 2].map(spot).reduce((best, next) => (next.cost < best.cost ? next : best))];
    }, []);
    const layouts = [1, 4, 16].map(layout);
    const spots = layouts.find((placed) => !placed.some(({ out }) => out)) ?? layouts[0];
    spots.forEach(({ shift, lift }, index) => {
      signs[index][0].style.setProperty("--shift", `${shift}px`);
      signs[index][0].style.setProperty("--lift", `${lift}px`);
    });
  }

  function syncProjection() {
    const lit = new Set([...viewEl.querySelectorAll("[data-node]:is(:hover, :has(:focus-visible))")].map((el) => el.dataset.node));
    const fed = new Set([...lit].map(hostOf));
    for (const el of viewEl.querySelectorAll("[data-node]")) {
      const markerEl = markers.get(el.dataset.node)?.markerEl;
      const states = { locked: !markerEl, busy: markerEl?.ariaBusy === "true", lit: Boolean(markerEl) && lit.has(el.dataset.node), fed: Boolean(markerEl) && el.matches(".link") && fed.has(el.dataset.node) && !lit.has(el.dataset.node) };
      for (const [state, on] of Object.entries(states)) el.toggleAttribute(`data-${state}`, on);
      toned(el, markerEl?.dataset.tone);
    }
  }

  function renderMarker(node) {
    const noticeEl = Object.assign(button("", undefined, "tag"), { hidden: true });
    const markerEl = compose("div", "marker", card({ label: node.code, title: node.title, onClick: () => openNode(node.id) }), noticeEl);
    markerEl.dataset.node = node.id;
    markers.set(node.id, { markerEl, noticeEl });
    resized.observe(markerEl);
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

  return {
    show() {
      const access = getAccess();
      tick();
      renderCredential(access);
      markers.clear();
      resized.disconnect();
      resized.observe(gatehouseEl);
      markersEl.replaceChildren(...access.nodes.map(renderMarker));
      viewEl.hidden = false;
      Promise.all([renderBadge(access), renderGatehouse()]).catch((error) => console.error("Could not load the home badge or projection", error));
    },
    load: (nodeId) => setBusy(nodeId, true),
    update(nodeId) {
      const pending = getController(nodeId).pending();
      const waiting = sumOf(pending, ({ count }) => count);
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
