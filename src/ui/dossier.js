import { button, compose, element, lingers, linkButton, readout, sheetHead, tagList, writeTo } from "./dom.js";
import { renderViews } from "./navigation.js";
import { rail } from "./rails.js";

export const formTab = (id, label, submitLabel, block) => ({ id, label, block: { type: "form", submitLabel, ...block } });

export const imageTab = (images, upload, { note, after } = {}) => formTab("image", "Add images", "Upload images", {
  note,
  fields: [
    { name: "purpose", label: "Use as", type: "select", options: [{ value: "attachment", label: "Attachments" }, { value: "portrait", label: "File photo (replaces the current one)" }] },
    { name: "caption", label: "Caption", maxLength: 200, wide: true },
    images.field("Images", { required: true, multiple: true })
  ],
  onSubmit: ({ purpose, caption, image: files }) => images.each(purpose === "portrait" ? files.slice(-1) : files, (file) => upload({ purpose, caption, file }), after)
});

export const fact = (term, description, tone) => ({ term, description, tone });
export const filePhoto = (images, id, name) => images.frame(images.portraitOf("target", id), { size: "portrait", caption: false, label: `File photo of ${name}` });

export function dossier({ visual, code, name, tags, note, facts, actions, main, side }) {
  return [
    compose("header", "panel dossier-head", visual,
      compose("div", "stack", sheetHead(code, name, tagList(tags)), note, compose("div", "stat-row", readout(facts, "readout fact-line"), actions.length > 0 && compose("div", "button-row", ...actions.map(([title, run]) => button(title, run)))))),
    compose("div", "dossier-body", side?.length > 0 && rail({ key: "file-details", label: "file details" }, "stack dossier-side", ...side), compose("div", "stack dossier-main", ...main))
  ];
}

export function fileTabs(view, items) {
  const viewsEl = element("div", "views");
  const panel = element("div", "stack");
  viewsEl.setAttribute("aria-label", "File sections");
  const select = (id) => { view.tab = id; panel.replaceChildren(...items.find((item) => item.id === id).draw().filter(Boolean)); };
  if (!items.some(({ id }) => id === view.tab)) view.tab = undefined;
  const active = view.tab ?? (items.find(({ count }) => count !== 0) ?? items[0]).id;
  renderViews(viewsEl, items, { activeId: active, onSelect: select });
  select(active);
  return compose("section", "stack", viewsEl, panel);
}

export function drawTrail(trailEl, steps) {
  trailEl.replaceChildren(...steps.flatMap(({ label, open }, index) => {
    const last = index === steps.length - 1;
    const node = last ? element("strong", "", label) : linkButton(label, `Back to ${label}`, open);
    if (last) node.setAttribute("aria-current", "page");
    return index ? [element("span", "", "›"), node] : [node];
  }));
}

export function createFileViewer(dialog) {
  const trailEl = element("nav", "trail");
  const statusEl = element("p", "status-line");
  const bodyEl = element("div", "dossier");
  const rootEl = compose("div", "file-view", trailEl, compose("div", "stat-row", statusEl), bodyEl);
  const say = writeTo(statusEl);
  let steps = [];
  trailEl.setAttribute("aria-label", "Path to this file");
  statusEl.setAttribute("role", "status");
  const scroller = () => rootEl.closest(".notes-body");

  function refresh() {
    if (!dialog.active) return;
    const content = steps.at(-1).draw();
    if (content) {
      dialog.settle(steps.at(-1).title());
      trailEl.hidden = steps.length < 2;
      drawTrail(trailEl, steps.map((step) => ({ label: step.title(), open: () => open(step) })));
      return bodyEl.replaceChildren(...content);
    }
    steps.pop();
    if (steps.length) show();
    else dialog.close();
  }

  function show() {
    const { title, kicker, clearance, scroll = 0 } = steps.at(-1);
    dialog.open({ kicker, title: title(), clearance, layout: "file", blocks: [{ type: "content", content: rootEl }] });
    refresh();
    if (dialog.active) scroller().scrollTop = scroll;
  }

  function open(step) {
    if (dialog.active) steps.at(-1).scroll = scroller().scrollTop;
    else steps = [];
    const kept = steps.filter(({ waiting }) => !waiting);
    const at = kept.findIndex(({ key }) => key === step.key);
    steps = at >= 0 ? kept.slice(0, at + 1) : [...kept, step];
    say("");
    show();
  }

  async function wait({ kicker, title }, request) {
    if (!await lingers(request)) return request;
    let notice = "Loading…";
    const step = { waiting: true, title: () => title, kicker, draw: () => [element("p", "form-note", notice)] };
    const waiting = () => dialog.active && steps.at(-1) === step;
    open(step);
    try {
      const result = await request;
      if (waiting()) return result;
    } catch (error) {
      notice = error.message;
      if (waiting()) refresh();
    }
  }

  function bookmark() {
    if (!dialog.active || steps.at(-1).waiting) return;
    const kept = steps;
    kept.at(-1).scroll = scroller().scrollTop;
    return { label: kept.at(-1).title(), open() { steps = kept; show(); } };
  }

  return { open, wait, refresh, bookmark, say, close: dialog.close, get active() { return dialog.active; } };
}
