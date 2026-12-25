import { NODES } from "./access.js";
import { getRankTone, loadGatehouseSvg, loadOwnBadge, titled } from "./badges/badges.js";
import { tag, card, compose, element, flagTags, linkButton, part, toned } from "./ui/dom.js";
import { layered } from "./ui/engine.js";
import { shortCode } from "./ui/navigation.js";
import { getRelativeLabel, getWorldDateLabel, getWorldTimeLabel } from "./rules/dates.js";
import { markReadButton } from "./ui/forms.js";
import { ownStep } from "./rules/conduct.js";
import { sumOf } from "./rules/format.js";
import { nodeAssignmentLabel } from "./rules/roster.js";

const GAP = 6;
const moved = (rect, dx, lift) => new DOMRect(rect.x + dx, rect.y - lift, rect.width, rect.height);
const apart = (a, b) => a.right + GAP <= b.left || b.right + GAP <= a.left || a.bottom + GAP <= b.top || b.bottom + GAP <= a.top;

export function createHome({ viewEl, getAccess, getController, openNode, reload, openProfile, markRead }) {
  const badgeEl = part(viewEl, "badge");
  const gatehouseEl = part(viewEl, "gatehouse");
  const markersEl = part(viewEl, "markers");
  const markers = new Map();
  const notices = new Map();
  const resized = new ResizeObserver(alignProjection);
  let projectionFrame;
  const write = (name, text) => { part(viewEl, name).textContent = text; };

  function tick() {
    const now = new Date().toISOString();
    write("time", getWorldTimeLabel(now));
    write("date", getWorldDateLabel(now));
  }

  function renderCredential(access) {
    write("rank", access.actingSac?.in_effect ? "Acting Special Agent in Charge" : access.rank);
    const nameEl = part(viewEl, "name");
    nameEl.replaceChildren(access.ncfoRanks.includes(access.rank) ? linkButton(titled(access), "Open your personnel file", openProfile) : titled(access));
    toned(part(viewEl, "title"), getRankTone(access.actingSac?.in_effect ? "sac" : access.rankKey));
    const assignments = [access.homeNode, access.subnodeAssignment].filter(Boolean);
    const flags = [...assignments.map(nodeAssignmentLabel), ...access.flags];
    part(viewEl, "flags").replaceChildren(...(flags.length ? [flagTags(flags)] : []));
  }

  async function renderBadge(access) {
    badgeEl.hidden = true;
    const badge = await loadOwnBadge(access);
    if (!badge || access !== getAccess()) return;
    badgeEl.innerHTML = badge.svgText;
    badgeEl.setAttribute("aria-label", `${access.rank} badge for ${titled(access)}${access.badgeNodes.length ? " · " + access.badgeNodes.join(", ").toUpperCase() : ""}`);
    badgeEl.hidden = false;
  }

  async function renderGatehouse() {
    try {
      const markup = !gatehouseEl.childElementCount && await loadGatehouseSvg();
      if (markup && !gatehouseEl.childElementCount) {
        gatehouseEl.innerHTML = markup;
        layered(gatehouseEl.querySelector("svg"), ".blackwall, .links, .well");
      }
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
      placed.push([0, -1, 1, -2, 2].map(spot).reduce((best, next) => (next.cost < best.cost ? next : best)));
      return placed;
    }, []);
    const layouts = [1, 4, 16].map(layout);
    const spots = layouts.find((placed) => !placed.some(({ out }) => out)) ?? layouts[0];
    spots.forEach(({ shift, lift }, index) => {
      signs[index][0].style.setProperty("--shift", `${shift}px`);
      signs[index][0].style.setProperty("--lift", `${lift}px`);
    });
  }

  const ACTIVE = "[data-node]:is(:hover, :focus-visible, :has(:focus-visible))";

  function syncProjection() {
    const lit = new Set([...viewEl.querySelectorAll(ACTIVE)].filter((el) => !el.querySelector(ACTIVE)).map((el) => el.dataset.node));
    for (const el of viewEl.querySelectorAll("[data-node]")) {
      const entry = markers.get(el.dataset.node);
      const states = { locked: !entry, busy: entry?.hostEl.ariaBusy === "true", lit: Boolean(entry) && lit.has(el.dataset.node) };
      for (const [state, on] of Object.entries(states)) el.toggleAttribute(`data-${state}`, on);
      if (el !== entry?.el) toned(el, entry?.tone);
    }
  }

  function scheduleProjection() {
    if (projectionFrame !== undefined) return;
    projectionFrame = requestAnimationFrame(() => {
      projectionFrame = undefined;
      if (!viewEl.hidden) syncProjection();
    });
  }

  const reachable = (node) => getAccess().nodes.includes(node);
  const plate = (node, label) => Object.assign(card({ label, title: node.title, onClick: () => openNode(node.id) }), { disabled: !reachable(node) });

  function entry(node, hostEl) {
    const el = node.parent ? plate(node, shortCode(node.code)) : hostEl;
    el.dataset.node = node.id;
    if (reachable(node)) markers.set(node.id, { el, hostEl, host: node.parent ?? node.id });
    return el;
  }

  function renderMarker(node, subnodes) {
    const markerEl = element("div", "marker");
    const noticeEl = Object.assign(element("div", "marker-notice"), { hidden: true });
    entry(node, markerEl);
    const rows = subnodes.map((sub) => entry(sub, markerEl));
    markerEl.append(plate(node, node.code), ...(rows.length ? [compose("div", "marker-subs", ...rows)] : []), noticeEl);
    notices.set(node.id, noticeEl);
    resized.observe(markerEl);
    return markerEl;
  }

  const group = (nodeId) => [...markers].filter(([, { host }]) => host === markers.get(nodeId).host);
  const setBusy = (nodeId, busy) => { markers.get(nodeId).hostEl.ariaBusy = String(busy); scheduleProjection(); };

  function settle(nodeId, tone, ...parts) {
    const { hostEl, host } = markers.get(nodeId);
    const noticeEl = notices.get(host);
    noticeEl.hidden = !parts.length;
    noticeEl.replaceChildren(...parts);
    toned(hostEl, parts.length && tone);
    setBusy(nodeId, false);
  }

  const readButton = (...places) => getAccess().can("oversight") ? [] : [markReadButton(() => markRead(...places))];

  window.setInterval(() => { if (!viewEl.hidden) tick(); }, 1000);
  for (const type of ["pointerover", "pointerout", "focusin", "focusout"]) viewEl.addEventListener(type, scheduleProjection);
  gatehouseEl.addEventListener("click", (event) => {
    const nodeId = event.target.closest(".halo")?.dataset.node;
    if (markers.has(nodeId)) openNode(nodeId);
  });

  return {
    show() {
      const access = getAccess();
      tick();
      renderCredential(access);
      part(viewEl, "own").hidden = true;
      markers.clear();
      resized.disconnect();
      resized.observe(gatehouseEl);
      resized.observe(badgeEl.parentElement);
      notices.clear();
      markersEl.replaceChildren(...NODES.filter((node) => !node.parent).map((node) => renderMarker(node, NODES.filter((sub) => sub.parent === node.id))));
      viewEl.hidden = false;
      Promise.all([renderBadge(access), renderGatehouse()]).catch((error) => console.error("Could not load the home badge or projection", error));
    },
    load: (nodeId) => setBusy(nodeId, true),
    update(nodeId, counts) {
      const pending = group(nodeId).flatMap(([id, member]) => {
        const list = getController(id).nav.pending(counts?.[id]);
        member.tone = sumOf(list, ({ count }) => count) ? "warning" : undefined;
        if (member.el !== member.hostEl) toned(member.el, member.tone);
        return list.map((item) => ({ ...item, node: id }));
      });
      const waiting = sumOf(pending, ({ count }) => count);
      settle(nodeId, "warning", ...(waiting ? [tag({ label: `${waiting} pending`, tone: "warning", onClick: () => openNode(pending[0].node, pending[0].id) }), ...readButton(...group(nodeId).map(([id]) => id))] : []));
    },
    summon(conduct) {
      const steps = conduct.map(ownStep).filter(({ summons }) => summons);
      const noticeEl = part(viewEl, "own");
      noticeEl.hidden = !steps.length;
      noticeEl.replaceChildren(...steps.flatMap(({ title, state, by, due }, index) => [index ? "\n" : "", linkButton(title, "Open your personnel file", openProfile), ` · ${[state, due && `${by} ${getRelativeLabel(due)}`].filter(Boolean).join(" · ")}`]), ...(steps.length ? [" ", ...readButton("home/conduct")] : []));
    },
    fail(nodeId) {
      for (const [, member] of group(nodeId)) member.tone = "danger";
      settle(nodeId, "danger", tag({ label: "Could not load · Retry", tone: "danger", onClick: (event) => {
        event.target.textContent = "Loading…";
        reload();
      } }));
    }
  };
}
