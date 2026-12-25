import { hashOf, placeIn, restrictedIn, samePlace, trailTo } from "./rules/place.js";
import { formatCount } from "./rules/format.js";
import { compose, element, part, toTop } from "./ui/dom.js";
import { markReadButton } from "./ui/forms.js";
import { drawTrail } from "./ui/dossier.js";
import { describe } from "./ui/tips.js";
import { focusRecord, recordAt, selectRecord, shortCode } from "./ui/navigation.js";

const HOME = Object.freeze({ id: "home", title: "HOME", icon: "gatehouse", path: ["home"] });

export function createNavigation({ barEl, indexEl, trailEl, getNodes, getActive, getHolder, navOf, render, files, isReady, canMarkRead, markRead }) {
  const visits = new Map();
  const groupsEl = part(indexEl, "groups");
  let now;
  let drawn = "";
  let queued = false;
  let readEl;

  const pageEl = () => navOf(getActive())?.page;

  function here() {
    const nav = navOf(getActive());
    if (!nav) return { path: HOME.path, record: null, label: HOME.title };
    const record = recordAt(nav.page);
    const label = record?.label || nav.groups().flatMap(({ pages }) => pages).find(({ active }) => active)?.label || "";
    return { path: [getActive(), ...nav.path()], record: record && { key: record.key, label: record.label }, label };
  }

  function linkTo({ label, code, icon, visual, path, count, active }, className) {
    const node = Object.assign(element("a", className), { href: hashOf(path) });
    node.append(...[visual?.draw(), code && element("small", "nav-code", shortCode(code)), element("span", "", label), count && element("b", "nav-count", formatCount(count))].filter(Boolean));
    node.dataset.path = path.join("/");
    if (icon && !visual) node.dataset.icon = icon;
    if (active) node.setAttribute("aria-current", "page");
    node.addEventListener("click", (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      visit(path, active && className === "index-link" ? null : undefined);
    });
    return node;
  }

  function barLink(entry) {
    const link = linkTo(entry, "node-link");
    link.setAttribute("aria-label", entry.label);
    return link;
  }

  function groupOf({ label, code, icon, visual, path, pages }, index) {
    const id = `indexGroup${index}`;
    const head = path ? linkTo({ label, code, icon, visual, path }, "index-head") : compose("h2", "index-head", visual?.draw(), code && element("small", "nav-code", shortCode(code)), element("span", "", label));
    head.id = id;
    if (icon && !visual) head.dataset.icon = icon;
    const list = pages.length > 0 && compose("ul", "", ...pages.map((page) => compose("li", "", linkTo(page, "index-link"))));
    if (list) list.setAttribute("aria-labelledby", id);
    return compose("section", "index-group", head, list);
  }

  function drawMarkRead(page) {
    readEl?.remove();
    if (!page?.count || !canMarkRead()) return;
    readEl = markReadButton(() => markRead(page.path.slice(-2).join("/")));
    pageEl().querySelector(":scope > .section-head > .section-head-title").append(readEl);
  }

  const nameOf = ({ path, label }) => (!restrictedIn(now.path) && restrictedIn(path)?.title) || label;

  function draw() {
    const active = getActive();
    const node = getNodes().find(({ id }) => id === active);
    const inner = getNodes().find(({ id, parent }) => parent === active && id === navOf(active).path()[0]);
    const listed = node ? navOf(active).groups() : [];
    const front = inner && listed.flatMap(({ pages }) => pages)[0]?.path;
    const pathOf = ({ id, parent }) => parent ? [parent, id] : id === active && front ? [id, ...front] : [id];
    const bar = [HOME, ...getNodes()].map((entry) => ({ ...entry, path: pathOf(entry), label: entry.title, name: entry.label, active: entry === (inner ?? node ?? HOME) }));
    const groups = listed.map((group, index) => ({ ...group, ...(!index && { label: node.title, icon: node.icon }), ...(group.path && { path: [active, ...group.path] }), pages: group.pages.map((page) => ({ ...page, path: [active, ...page.path] })) }));
    const steps = now?.trail ?? [];
    indexEl.hidden = !node;
    trailEl.hidden = !steps.length;
    if (steps.length) drawTrail(trailEl, [...steps.map((step) => ({ label: nameOf(step), open: () => history.go(step.at - now.at) })), { label: now.label }]);
    const next = JSON.stringify([bar, groups]);
    if (next === drawn) return;
    drawn = next;
    const focused = [barEl, groupsEl].find((el) => el.contains(document.activeElement));
    const path = focused && document.activeElement.dataset.path;
    barEl.replaceChildren(...bar.filter(({ parent }) => !parent).map((host) => {
      const subnodes = bar.filter(({ parent }) => parent === host.id).map((entry) => describe(barLink(entry), entry.name));
      return compose("div", "node-family", barLink(host), subnodes.length > 0 && compose("div", "node-subs", ...subnodes));
    }));
    groupsEl.replaceChildren(...groups.map(groupOf));
    drawMarkRead(groups.flatMap(({ pages }) => pages).find((page) => page.active));
    if (path) focused.querySelector(`[data-path="${path}"]`)?.focus({ preventScroll: true });
  }

  function hold(place, write) {
    now = { ...place, holder: getHolder() };
    history[write](now, "", hashOf(now.path, now.record));
  }

  const leave = () => { if (now) visits.set(now.at, { scroll: scrollY, reopen: files.bookmark() }); };

  function show([nodeId, ...path], key) {
    if (key !== undefined) selectRecord(navOf(nodeId)?.at(...path), key);
    return render(nodeId, ...path);
  }

  function go(path, { key, followed } = {}) {
    if (!isReady()) return;
    leave();
    const from = now;
    const opened = show(path, key);
    const place = here();
    if (!from) hold({ ...place, at: 0, trail: [] }, "replaceState");
    else if (!samePlace(from, place)) {
      const { reopen } = visits.get(from.at);
      const trail = followed && from.path[0] !== HOME.id ? trailTo(place, { ...from, label: reopen?.label ?? from.label }) : [];
      hold({ ...place, at: from.at + 1, trail }, "pushState");
      toTop();
      if (key) focusRecord(pageEl());
    } else if (!followed && from.trail.length) hold({ ...from, trail: [] }, "replaceState");
    draw();
    return opened;
  }

  function sync() {
    queued = false;
    if (!now || !isReady()) return;
    const place = here();
    if (!samePlace(now, place) || now.label !== place.label) hold({ ...now, ...place }, "replaceState");
    draw();
  }

  function restore() {
    const at = history.state?.at ?? (now ? now.at + 1 : 0);
    const { path, record = null, trail = [] } = history.state?.path && history.state.holder === getHolder() ? history.state : placeIn(location.hash) ?? HOME;
    if (now) leave();
    if (getNodes().some(({ id, parent }) => !parent && id === path[0])) show(path, record?.key ?? null);
    else render(...HOME.path);
    hold({ ...here(), at, trail }, "replaceState");
    draw();
    const { scroll = 0, reopen } = visits.get(at) ?? {};
    scrollTo({ top: scroll, behavior: "instant" });
    reopen?.open();
  }

  function onHistory() {
    if (!isReady()) return;
    const openEl = document.activeElement?.closest("dialog") ?? document.querySelector("dialog[open]");
    if (!openEl) return restore();
    hold({ ...now, at: (history.state?.at ?? now.at) + 1 }, "pushState");
    openEl.requestClose?.();
  }

  const visit = (path, key) => go(path, { key });
  const follow = (path, key) => go(path, { key, followed: true });

  history.scrollRestoration = "manual";
  window.addEventListener("popstate", onHistory);

  return {
    visit, follow, restore,
    changed() {
      if (queued) return;
      queued = true;
      queueMicrotask(sync);
    },
    clear() {
      now = undefined;
      drawn = "";
      visits.clear();
      barEl.replaceChildren();
      groupsEl.replaceChildren();
      readEl?.remove();
      trailEl.replaceChildren();
    },
    forget() { if (history.state?.path || placeIn(location.hash)) history.replaceState(null, "", location.pathname + location.search); }
  };
}
