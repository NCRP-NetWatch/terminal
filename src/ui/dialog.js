import { getWorldStampPresentation } from "../rules/dates.js";
import { button, element, linkButton, part, statList, tagList, toned } from "./dom.js";
import { createControl } from "./fields.js";

function renderNote(note) {
  const item = toned(element("li"), note.tone);
  const date = note.addedAt ? getWorldStampPresentation(note.addedAt) : null;
  if (note.title || note.addedAt) {
    const head = element("div", "note-head");
    const title = note.onOpen ? linkButton(note.title ?? "", note.openLabel ?? note.title, note.onOpen) : element("strong", "", note.title ?? "");
    title.classList.add("note-title");
    head.append(title);
    if (note.addedAt) {
      const time = element("time", "note-date", date?.label ?? note.addedAt);
      time.dateTime = date?.iso ?? note.addedAt;
      head.append(time);
    }
    item.append(head);
  }
  item.append(element("p", "note-text", note.text || ""));
  const details = [note.author, note.meta].filter(Boolean).join(" · ");
  if (details) item.append(element("span", "note-meta", details));
  return item;
}

function renderField(field) {
  if (field.type === "checkboxes") {
    const group = element("fieldset", "field field-checks");
    group.append(element("legend", "", field.label));
    for (const option of field.options) {
      const label = element("label");
      const input = element("input");
      input.type = "checkbox";
      input.name = field.name;
      input.value = option.value;
      input.checked = Boolean(field.value?.includes(option.value));
      label.append(input, ` ${option.label}`);
      group.append(label);
    }
    return group;
  }
  const wide = field.type === "textarea";
  const label = element("label", `field${wide ? " field-wide" : ""}`, field.label);
  label.append(createControl({ ...field, required: false, className: wide ? undefined : "field-compact" }));
  return label;
}

function readFormValues(form, fields) {
  const values = {};
  for (const field of fields) {
    if (field.type === "checkboxes") {
      values[field.name] = [...form.querySelectorAll(`input[name="${field.name}"]:checked`)].map((input) => input.value);
    } else {
      values[field.name] = form.elements[field.name].value.trim();
    }
  }
  return values;
}

function renderForm(block) {
  const form = element("form", "notes-form");
  const message = element("p", "status-line");
  message.setAttribute("role", "status");
  message.setAttribute("aria-live", "polite");
  const say = (text) => { message.textContent = text; };
  const submit = element("button", "button-primary", block.submitLabel ?? "Save");
  submit.type = "submit";
  const fields = element("div", "field-grid");
  fields.append(...block.fields.map(renderField));
  if (block.note) form.append(element("p", "form-note", block.note));
  form.append(fields, submit, message);

  form.addEventListener("change", () => block.onChange?.(readFormValues(form, block.fields), form));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = readFormValues(form, block.fields);
    const missing = block.fields.find((field) => field.required && !(Array.isArray(values[field.name]) ? values[field.name].length : values[field.name]));
    if (missing) return say(`${missing.label} is required.`);
    submit.disabled = true;
    say("Saving…");
    try {
      await block.onSubmit(values);
    } catch (error) {
      say(`Not saved. ${error.message ?? "Try again."}`);
      submit.disabled = false;
    }
  });
  block.onChange?.(readFormValues(form, block.fields), form);
  return form;
}

const BLOCK_RENDERERS = {
  notes(block) {
    const list = element("ol", "notes-list");
    const items = (block.notes ?? []).map(renderNote);
    if (!items.length) items.push(element("li", "", block.emptyText ?? "No notes recorded."));
    list.replaceChildren(...items);
    return list;
  },
  facts(block) {
    const list = element("dl", "notes-facts");
    for (const item of block.items) {
      const row = toned(element("div", `notes-fact${item.wide ? " notes-fact-wide" : ""}`), item.tone);
      row.append(element("dt", "", item.label), element("dd", "", item.value ?? "—"));
      list.append(row);
    }
    return list;
  },
  form: renderForm,
  tabs(block, state) {
    const wrapper = element("div", "notes-tabs");
    const tablist = element("div", "notes-tablist");
    tablist.setAttribute("role", "tablist");
    if (block.heading) tablist.setAttribute("aria-label", block.heading);
    const remembered = state.tabs.get(block.id);
    const active = block.tabs.some((tab) => tab.id === remembered) ? remembered : block.tabs[0]?.id;
    const buttons = [];
    const panels = [];

    const select = (id, focus = false) => {
      if (block.id) state.tabs.set(block.id, id);
      block.tabs.forEach((tab, index) => {
        const selected = tab.id === id;
        buttons[index].setAttribute("aria-selected", String(selected));
        buttons[index].tabIndex = selected ? 0 : -1;
        panels[index].hidden = !selected;
        if (selected && focus) buttons[index].focus();
      });
    };

    block.tabs.forEach((tab, index) => {
      const tabId = `notes-tab-${block.id ?? "tabs"}-${tab.id}`;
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
    if (active) select(active);
    return wrapper;
  }
};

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

  function renderBlock(block) {
    const section = toned(element("section", "notes-block"), block.tone);
    section.dataset.type = block.type;
    if (block.heading) section.append(element("h3", "block-heading", block.heading));
    section.append(BLOCK_RENDERERS[block.type](block, state));
    return section;
  }

  function open(view) {
    kickerEl.textContent = view.kicker ?? "";
    titleEl.textContent = view.title ?? "";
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
        region.append(...blocks.filter((block) => (block.area ?? "main") === area).map(renderBlock));
        return region;
      }));
    } else {
      bodyEl.replaceChildren(...blocks.map(renderBlock));
    }
    if (!dialogEl.open) dialogEl.showModal();
  }

  function close() {
    if (dialogEl.open) dialogEl.close();
  }

  closeEl.addEventListener("click", close);
  dialogEl.addEventListener("click", (event) => {
    if (event.target === dialogEl) close();
  });

  return { open, close };
}
