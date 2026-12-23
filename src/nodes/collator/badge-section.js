import { renderNavButtons } from "../../ui/navigation.js";
import { element, linkButton, part } from "../../ui/dom.js";
import { createControl } from "../../ui/fields.js";
import { withBuildings, getBadgeFields, loadBadgeEntries, renderBadgeSvg } from "../../badges/badges.js";
import { downloadPng } from "../../badges/export.js";
import { NODES } from "../../access.js";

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
    if (!tokens.length) return placeholderFieldsEl.replaceChildren(element("p", "form-note", "This badge has no fields to complete."));

    item.fieldValues ??= {};
    placeholderFieldsEl.replaceChildren(...tokens.map((token) => {
      item.fieldValues[token] ??= "";
      const name = token.slice(1, -1);
      const label = element("label", "field", name);
      const input = createControl({
        name: name.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
        maxLength: 80,
        placeholder: `Enter ${name.toLowerCase()}`,
        value: item.fieldValues[token]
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
      const fields = [["Home NODE", false], ["SUBNODE", true]].map(([name, isSubnode]) => {
        const nodes = NODES.filter((node) => Boolean(node.parent) === isSubnode);
        const label = element("label", "field", name);
        const input = createControl({ name: isSubnode ? "badge_subnode" : "badge_node", type: "select", value: nodes.find(({ id }) => item.nodes.includes(id))?.id ?? "", options: [{ value: "", label: "None" }, ...nodes.map(({ id, title }) => ({ value: id, label: title }))] });
        input.disabled = !canExport();
        label.append(input);
        return { label, input };
      });
      for (const { label, input } of fields) {
        input.addEventListener("change", () => {
          item.nodes = fields.map(({ input }) => input.value).filter(Boolean);
          renderPreview(item);
        });
        placeholderFieldsEl.append(label);
      }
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
    if (loading) return;
    const request = loadBadgeEntries();
    loading = request;
    request.then((items) => {
      if (loading !== request) return;
      entries = items;
      renderEntries();
    }).catch((error) => {
      if (loading !== request) return;
      console.error(error);
      loading = undefined;
      badgePromptEl.replaceChildren(`Could not load the badges. ${error.message ?? ""} `, linkButton("Retry", "Retry loading badges", loadEntries));
    });
  }

  downloadBtn.addEventListener("click", async () => {
    const item = entries[activeIndex];
    if (!canExport() || !item) return;

    const request = loading;
    downloadBtn.disabled = true;
    try {
      await downloadPng(getRenderedSvg(item), item.id);
    } catch (error) {
      console.error(error);
      if (request !== loading || item !== entries[activeIndex]) return;
      badgePromptEl.textContent = `Could not download the badge. ${error.message ?? "Try again."}`;
      badgePromptEl.hidden = false;
    } finally {
      if (request === loading) downloadBtn.disabled = false;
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
      downloadBtn.disabled = false;
      previewEl.replaceChildren();
      placeholderFieldsEl.replaceChildren();
      renderEntries();
    }
  };
}
