import { renderNavButtons } from "../../ui/navigation.js";
import { element, part } from "../../ui/dom.js";
import { createControl } from "../../ui/fields.js";
import { badgeNodes, withBuildings, getBadgeFields, loadBadgeEntries, renderBadgeSvg } from "../../badges/badges.js";
import { downloadPng } from "../../badges/export.js";

export function createBadgeSection({ rootEl, canExport, text, getAccess }) {
  const badgeNavEl = part(rootEl, "groups");
  const badgePromptEl = part(rootEl, "badge-prompt");
  const badgeWorkspaceEl = part(rootEl, "badge-workspace");
  const previewEl = part(rootEl, "preview");
  const placeholderFieldsEl = part(rootEl, "badge-fields");
  const downloadBtn = part(rootEl, "download");
  let entries = [];
  let activeIndex = -1;
  let loading;

  const getRenderedSvg = (item) => renderBadgeSvg(item.buildings ? withBuildings(item.template, item.buildings, item.nodes) : item.svgText, item.fieldValues);
  const renderPreview = (item) => { previewEl.innerHTML = getRenderedSvg(item); };

  function renderFields(item) {
    const tokens = getBadgeFields(item.svgText);
    if (!tokens.length) return placeholderFieldsEl.replaceChildren(element("p", "form-note", "This badge has no bracketed fields to fill in."));

    item.fieldValues ??= {};
    placeholderFieldsEl.replaceChildren(...tokens.map((token) => {
      const name = token.slice(1, -1);
      const label = element("label", "field", name);
      const input = createControl({
        name: name.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
        maxLength: 80,
        placeholder: `Enter ${name.toLowerCase()}`,
        value: item.fieldValues[token] ?? ""
      });
      input.disabled = !canExport();
      input.addEventListener("input", () => {
        item.fieldValues[token] = input.value;
        renderPreview(item);
      });
      label.append(input);
      return label;
    }));
    if (item.buildings) {
      item.nodes ??= [...getAccess().badgeNodes];
      const field = element("fieldset", "field");
      field.append(element("legend", "", "NODE assignments"));
      for (const { id, title } of badgeNodes) {
        const label = element("label", "check");
        const input = createControl({ name: "badge_node", type: "checkbox", value: id });
        input.checked = item.nodes.includes(id);
        input.disabled = !canExport();
        input.addEventListener("change", () => {
          item.nodes = [...field.querySelectorAll("input:checked")].map((box) => box.value);
          renderPreview(item);
        });
        label.append(input, title);
        field.append(label);
      }
      placeholderFieldsEl.append(field);
    }
  }

  function selectEntry(index) {
    const item = entries[index];
    activeIndex = item ? index : -1;
    downloadBtn.hidden = !canExport();
    badgePromptEl.textContent = text("collator.badges");
    badgePromptEl.hidden = Boolean(item);
    badgeWorkspaceEl.hidden = !item;
    if (!item) return;
    renderFields(item);
    renderPreview(item);
  }

  function renderEntries() {
    if (activeIndex < 0 && entries.length) activeIndex = Math.max(0, entries.findIndex((item) => item.id === getAccess().rankKey));
    renderNavButtons(badgeNavEl, entries.map((item, index) => ({ id: String(index), label: item.label })), {
      activeId: String(activeIndex),
      onSelect: (id) => selectEntry(Number(id))
    });
    selectEntry(activeIndex);
  }

  function loadEntries() {
    loading ??= loadBadgeEntries().then((items) => {
      entries = items;
      renderEntries();
    }).catch((error) => {
      console.error(error);
      loading = undefined;
      badgePromptEl.textContent = `Could not load the badges. ${error.message ?? "Try again."}`;
    });
  }

  downloadBtn.addEventListener("click", async () => {
    const item = entries[activeIndex];
    if (!canExport() || !item) return;

    downloadBtn.disabled = true;
    try {
      await downloadPng(getRenderedSvg(item), item.id);
    } catch (error) {
      console.error(error);
      badgePromptEl.textContent = `Could not download the badge. ${error.message ?? "Try again."}`;
      badgePromptEl.hidden = false;
    } finally {
      downloadBtn.disabled = false;
    }
  });

  return {
    show() {
      renderEntries();
      loadEntries();
    },
    reset() {
      entries = [];
      activeIndex = -1;
      loading = undefined;
      renderEntries();
    }
  };
}
