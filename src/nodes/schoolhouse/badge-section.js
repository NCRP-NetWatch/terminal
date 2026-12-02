import { renderNavButtons } from "../../ui/navigation.js";
import { element, part } from "../../ui/dom.js";
import { createControl } from "../../ui/fields.js";
import { getBadgeFields, loadBadgeEntries, namespaceBadgeSvgIds, renderBadgeSvg } from "../../badges/badges.js";
import { makeBadgeExportSvg, makePng } from "./badge-export.js";

export function createBadgeSection({ rootEl, badgeNavEl, canExport }) {
  const badgePromptEl = part(rootEl, "badge-prompt");
  const badgeWorkspaceEl = part(rootEl, "badge-workspace");
  const previewEl = part(rootEl, "preview");
  const placeholderFieldsEl = part(rootEl, "badge-fields");
  const downloadBtn = part(rootEl, "download");
  const prompt = badgePromptEl.textContent;
  let entries = [];
  let activeIndex = -1;
  let loading;

  const getRenderedSvg = (item) => namespaceBadgeSvgIds(renderBadgeSvg(item.svgText, item.fieldValues));
  const renderPreview = (item) => { previewEl.innerHTML = getRenderedSvg(item); };

  function renderFields(item) {
    const tokens = getBadgeFields(item.svgText);
    if (!tokens.length) return placeholderFieldsEl.replaceChildren(element("p", "form-note", "This badge has no bracketed fields to fill in."));

    item.fieldValues ??= {};
    placeholderFieldsEl.replaceChildren(...tokens.map((token, index) => {
      const name = token.slice(1, -1);
      const label = element("label", "field", name);
      const input = createControl({
        name: name.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
        maxLength: 80,
        placeholder: `Enter ${name.toLowerCase()}`,
        value: item.fieldValues[token] ?? ""
      });
      input.id = `badge-placeholder-${index}`;
      input.disabled = !canExport();
      input.addEventListener("input", () => {
        item.fieldValues[token] = input.value;
        renderPreview(item);
      });
      label.append(input);
      return label;
    }));
  }

  function selectEntry(index) {
    const item = entries[index];
    activeIndex = item ? index : -1;
    downloadBtn.hidden = !canExport();
    badgePromptEl.textContent = prompt;
    badgePromptEl.hidden = Boolean(item);
    badgeWorkspaceEl.hidden = !item;
    if (!item) return;
    renderFields(item);
    renderPreview(item);
  }

  function renderEntries() {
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
      const url = URL.createObjectURL(await makePng(await makeBadgeExportSvg(getRenderedSvg(item))));
      const link = element("a");
      link.href = url;
      link.download = `${item.id}.png`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      console.error("Could not download the badge as PNG", error);
    } finally {
      downloadBtn.disabled = false;
    }
  });

  return {
    show() {
      badgeNavEl.hidden = false;
      renderEntries();
      loadEntries();
    },
    hide() {
      badgeNavEl.hidden = true;
    },
    reset() {
      entries = [];
      activeIndex = -1;
      loading = undefined;
      renderEntries();
    }
  };
}
