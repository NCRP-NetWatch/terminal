import { renderNavButtons } from "../../ui/navigation.js";
import { element, part } from "../../ui/dom.js";
import { createControl } from "../../ui/fields.js";
import { getBadgeFields, namespaceBadgeSvgIds, renderBadgeSvg } from "../../badges/badges.js";
import { makeBadgeExportSvg, makePng } from "./badge-export.js";

export function createBadgeSection({ viewEl, badgeNavEl, canExport }) {
  const badgePromptEl = part(viewEl, "badge-prompt");
  const badgeWorkspaceEl = part(viewEl, "badge-workspace");
  const previewEl = part(viewEl, "preview");
  const placeholderFieldsEl = part(viewEl, "badge-fields");
  const downloadBtn = part(viewEl, "download");
  let entries = [];
  let activeIndex = -1;

  const getRenderedSvg = (item) => namespaceBadgeSvgIds(renderBadgeSvg(item.svgText, item.fieldValues));
  const renderPreview = (item) => { previewEl.innerHTML = getRenderedSvg(item); };

  function renderFields(item) {
    const tokens = getBadgeFields(item.svgText);
    if (!tokens.length) {
      placeholderFieldsEl.replaceChildren(element("p", "form-note", "This badge has no bracketed fields to fill in."));
      return;
    }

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
    badgePromptEl.hidden = Boolean(item);
    badgeWorkspaceEl.hidden = !item;
    if (!item) return;
    renderFields(item);
    renderPreview(item);
  }

  downloadBtn.addEventListener("click", async () => {
    const item = entries[activeIndex];
    if (!canExport() || !item) return;

    downloadBtn.disabled = true;
    try {
      const url = URL.createObjectURL(await makePng(await makeBadgeExportSvg(getRenderedSvg(item))));
      const link = element("a");
      link.href = url;
      const svgName = item.downloadName || item.file.split("/").pop() || `${item.id}.svg`;
      link.download = svgName.replace(/\.svg$/i, "") + ".png";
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
    setData(items) {
      entries = Array.isArray(items) ? items : [];
      if (activeIndex >= entries.length) activeIndex = -1;
    },
    show() {
      badgeNavEl.hidden = false;
      renderNavButtons(badgeNavEl, entries.map((item, index) => ({ id: String(index), label: item.label })), {
        activeId: String(activeIndex),
        onSelect: (id) => selectEntry(Number(id))
      });
      selectEntry(activeIndex);
    },
    hide() {
      badgeNavEl.hidden = true;
    }
  };
}
