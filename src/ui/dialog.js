import { getWorldStampPresentation } from "../rules/dates.js";
import { actionBar, button, classify, compose, element, linkButton, part, statList, tagList, timeTag, toned } from "./dom.js";
import { renderForm } from "./forms.js";
import { prose } from "./markdown.js";

function renderNote(note) {
  const item = toned(element("li"), note.tone);
  const date = note.addedAt ? getWorldStampPresentation(note.addedAt) : null;
  if (note.title || note.addedAt) {
    const head = element("div", "note-head");
    const title = note.onOpen ? linkButton(note.title, note.openLabel, note.onOpen) : element("strong", "", note.title ?? "");
    title.classList.add("note-title");
    head.append(title);
    if (note.addedAt) head.append(timeTag(date?.label ?? note.addedAt, date?.iso ?? note.addedAt, "note-date"));
    item.append(head);
  }
  item.append(prose(note.text, "note-text"));
  if (note.visual) item.append(note.visual);
  const details = [note.author, note.meta].filter(Boolean).join(" · ");
  if (details) item.append(element("span", "note-meta", details));
  return item;
}

export const editTabs = (id, heading, edit, remove, removeLabel = "Remove", extra = []) => ({ type: "tabs", id, heading, tabs: [{ id: "edit", label: "Edit", block: edit }, ...extra, { id: "remove", label: removeLabel, block: remove }] });

export const notesList = (notes, emptyText, className = "notes-list") => compose("ol", className, ...(notes.length ? notes.map(renderNote) : [element("li", "", emptyText)]));
export const timeline = (notes, emptyText) => notesList(notes, emptyText, "notes-list timeline");
export const historyBlock = (label, notes) => compose("details", "history", compose("summary", "block-heading", `${label} (${notes.length})`), notesList(notes.toReversed(), "No changes recorded."));

const BLOCK_RENDERERS = {
  notes: (block) => (block.timeline ? timeline : notesList)(block.notes, block.emptyText),
  facts(block) {
    const list = element("dl", "notes-facts");
    for (const item of block.items) {
      const row = toned(element("div", `notes-fact${item.wide ? " notes-fact-wide" : ""}`), item.tone);
      row.append(element("dt", "", item.label), element("dd", "", item.value ?? "—"));
      list.append(row);
    }
    return list;
  },
  content: (block) => block.content,
  form: renderForm,
  actions: (block) => actionBar(block.actions)[0],
  tabs(block, state) {
    const wrapper = element("div", "notes-tabs");
    const tablist = element("div", "notes-tablist");
    tablist.setAttribute("role", "tablist");
    tablist.setAttribute("aria-label", block.heading);
    const remembered = state.tabs.get(block.id) ?? block.active;
    const active = block.tabs.some((tab) => tab.id === remembered) ? remembered : block.tabs[0].id;
    const buttons = [];
    const panels = [];

    const select = (id, focus = false) => {
      state.tabs.set(block.id, id);
      block.tabs.forEach((tab, index) => {
        const selected = tab.id === id;
        buttons[index].setAttribute("aria-selected", String(selected));
        buttons[index].tabIndex = selected ? 0 : -1;
        panels[index].hidden = !selected;
        if (selected && focus) buttons[index].focus();
      });
    };

    block.tabs.forEach((tab, index) => {
      const tabId = `notes-tab-${block.id}-${tab.id}`;
      const tabButton = button(tab.label, () => select(tab.id), "notes-tab");
      tabButton.id = tabId;
      tabButton.setAttribute("role", "tab");
      tabButton.setAttribute("aria-controls", `${tabId}-panel`);
      tabButton.addEventListener("keydown", (event) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        select(block.tabs[(index + step + block.tabs.length) % block.tabs.length].id, true);
      });
      const panel = element("div", "panel");
      panel.id = `${tabId}-panel`;
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", tabId);
      panel.append(BLOCK_RENDERERS[tab.block.type](tab.block, state));
      buttons.push(tabButton);
      panels.push(panel);
    });
    tablist.append(...buttons);
    wrapper.append(tablist, ...panels);
    select(active);
    return wrapper;
  }
};

export function renderBlock(block, state = { tabs: new Map() }) {
  const section = toned(element("section", "notes-block"), block.tone);
  section.dataset.type = block.type;
  if (block.heading) section.append(element("h3", "block-heading", block.heading));
  section.append(BLOCK_RENDERERS[block.type](block, state));
  return section;
}

const DOSSIER_AREAS = ["aside", "main", "ops"];

function renderHeaderStrip(view) {
  const strip = element("div", "notes-strip");
  if (view.tags?.length) strip.append(tagList(view.tags));
  if (view.stats?.length) strip.append(statList(view.stats));
  return strip;
}

export function createDialog(dialogEl) {
  const kickerEl = part(dialogEl, "kicker");
  const titleEl = part(dialogEl, "title");
  const bodyEl = part(dialogEl, "body");
  const closeEl = part(dialogEl, "close");
  const state = { tabs: new Map() };
  let lastView = "";
  let edited = false;
  let pressedOutside = false;
  let revision = 0;

  const draw = (block) => renderBlock(block, state);

  function open(view) {
    revision += 1;
    kickerEl.textContent = view.kicker ?? "";
    titleEl.textContent = view.title ?? "";
    classify(dialogEl, view.clearance);
    const viewKey = `${view.kicker ?? ""}\n${view.title ?? ""}`;
    if (viewKey !== lastView || !dialogEl.open) state.tabs.clear();
    lastView = viewKey;
    const blocks = (view.blocks ?? []).filter(Boolean);
    const dossier = view.layout === "dossier";
    dialogEl.classList.toggle("notes-dialog-dossier", dossier);
    bodyEl.classList.toggle("notes-body-dossier", dossier);
    dialogEl.querySelector(".notes-strip")?.remove();
    if (view.tags?.length || view.stats?.length) bodyEl.before(renderHeaderStrip(view));

    if (dossier) {
      bodyEl.replaceChildren(...DOSSIER_AREAS.map((area) => {
        const region = element("div", `notes-region notes-region-${area}`);
        region.append(...blocks.filter((block) => (block.area ?? "main") === area).map(draw));
        return region;
      }));
    } else {
      bodyEl.replaceChildren(...blocks.map(draw));
    }
    edited = false;
    if (!dialogEl.open) dialogEl.showModal();
    if (view.focus) bodyEl.querySelector(`[name="${view.focus}"]`)?.focus();
  }

  function close() {
    revision += 1;
    if (dialogEl.open) dialogEl.close();
    bodyEl.replaceChildren();
  }

  closeEl.addEventListener("click", close);
  bodyEl.addEventListener("input", () => { edited = true; });
  dialogEl.addEventListener("close", () => { edited = false; });
  dialogEl.addEventListener("cancel", (event) => { if (edited) event.preventDefault(); });
  dialogEl.addEventListener("pointerdown", (event) => { pressedOutside = event.target === dialogEl; });
  dialogEl.addEventListener("click", (event) => { if (event.target === dialogEl && pressedOutside && !edited) close(); });
  window.addEventListener("beforeunload", (event) => { if (edited) event.preventDefault(); });

  const form = ({ run, ...block }) => ({ type: "form", ...block, onSubmit: async (values, formEl) => {
    const notice = await run(values, formEl);
    if (!notice && formEl.isConnected && dialogEl.open) close();
    return notice;
  } });

  const formIn = (kicker) => (title, block) => open({ kicker, title, blocks: [form(block)] });

  async function reopen(run, find, show) {
    const opened = revision;
    const notice = await run();
    if (notice || opened !== revision || !dialogEl.open) return notice;
    const record = find();
    if (record) show(record);
    else close();
  }

  return { open, close, form, formIn, reopen };
}
