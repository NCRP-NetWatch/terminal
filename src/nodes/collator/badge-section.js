import { renderNavButtons } from "../../ui/navigation.js";
import { compose, element, part, writeTo } from "../../ui/dom.js";
import { renderField } from "../../ui/forms.js";
import { verifiedDownload } from "../../ui/markdown.js";
import { withBuildings, getBadgeFields, loadBadgeEntries, renderBadgeSvg } from "../../badges/badges.js";
import { downloadPng } from "../../badges/export.js";
import { NODES } from "../../access.js";
import { titleCase } from "../../rules/format.js";

const PLACES = [["badge_node", "Home NODE", false], ["badge_subnode", "SUBNODE", true]].map(([name, label, isSubnode]) => ({ name, label, nodes: NODES.filter((node) => Boolean(node.parent) === isSubnode) }));

export function createBadgeSection({ rootEl, canExport, getAccess }) {
  const navEl = part(rootEl, "groups");
  const workspaceEl = part(rootEl, "badge-workspace");
  const previewEl = part(rootEl, "preview");
  const formEl = part(rootEl, "badge-fields");
  const say = writeTo(part(rootEl, "status"));
  let entries = [];
  let activeIndex = -1;
  let loading;

  const svgOf = (item) => renderBadgeSvg(item.buildings ? withBuildings(item.template, item.buildings, item.nodes) : item.svgText, item.values);
  const renderPreview = (item) => { previewEl.innerHTML = svgOf(item); };

  function selectEntry(index) {
    const item = entries[index];
    activeIndex = item ? index : -1;
    workspaceEl.hidden = !item;
    if (!item) return;
    const tokens = getBadgeFields(item.svgText);
    item.values ??= Object.fromEntries(tokens.map((token) => [token, ""]));
    item.nodes ??= [...getAccess().badgeNodes];
    const fields = [
      ...tokens.map((token) => ({ name: token, label: titleCase(token.slice(1, -1)), maxLength: 80, value: item.values[token], wide: true })),
      ...(item.buildings ? PLACES.map(({ name, label, nodes }) => ({ name, label, type: "select", value: nodes.find(({ id }) => item.nodes.includes(id))?.id, options: [{ value: "", label: "None" }, ...nodes.map(({ id, title }) => ({ value: id, label: title }))] })) : [])
    ];
    const grid = compose("div", "field-grid", ...fields.map(renderField));
    const controls = [...grid.querySelectorAll("[name]")];
    for (const control of controls) control.disabled = !canExport();
    grid.addEventListener("input", () => {
      const chosen = Object.fromEntries(controls.map(({ name, value }) => [name, value]));
      item.values = Object.fromEntries(tokens.map((token) => [token, chosen[token]]));
      if (item.buildings) item.nodes = PLACES.map(({ name }) => chosen[name]).filter(Boolean);
      renderPreview(item);
    });
    formEl.replaceChildren(...[fields.length ? grid : element("p", "form-note", "This badge has no fields to complete."), canExport() && verifiedDownload("Download badge", () => downloadPng(svgOf(item), item.id))].filter(Boolean));
    renderPreview(item);
  }

  function renderEntries() {
    if (activeIndex < 0 && entries.length) activeIndex = Math.max(0, entries.findIndex((item) => item.id === getAccess().rankKey));
    renderNavButtons(navEl, entries.map((item, index) => ({ id: String(index), label: item.label })), { activeId: String(activeIndex), onSelect: (id) => selectEntry(Number(id)) });
    selectEntry(activeIndex);
  }

  async function loadEntries() {
    if (loading) return;
    const request = loading = loadBadgeEntries();
    say("Loading badges…");
    try {
      const items = await request;
      if (loading !== request) return;
      entries = items;
      say("");
      renderEntries();
    } catch (error) {
      if (loading !== request) return;
      console.error(error);
      loading = undefined;
      say(`Could not load the badges. ${error.message ?? "Try again."}`);
    }
  }

  return {
    show: loadEntries,
    reset() {
      entries = [];
      activeIndex = -1;
      loading = undefined;
      say("");
      for (const el of [previewEl, formEl]) el.replaceChildren();
      renderEntries();
    }
  };
}
