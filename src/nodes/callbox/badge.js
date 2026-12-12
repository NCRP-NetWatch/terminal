import { part, writeTo } from "../../ui/dom.js";
import { loadOwnBadge } from "../../badges/badges.js";
import { downloadPng } from "../academy/badge-export.js";

export function createBadge({ rootEl, getAccess }) {
  const previewEl = part(rootEl, "preview");
  const downloadEl = part(rootEl, "download");
  const say = writeTo(part(rootEl, "status"));
  let badge;

  downloadEl.addEventListener("click", () => void downloadPng(badge.svgText, badge.id).catch((error) => say(`Could not download the badge. ${error.message}`)));

  return {
    async render() {
      const access = getAccess();
      const loaded = await loadOwnBadge(access).catch((error) => void say(`Could not load your badge. ${error.message}`));
      if (access !== getAccess()) return;
      badge = loaded;
      previewEl.innerHTML = badge?.svgText ?? "";
      downloadEl.hidden = !badge;
    },
    reset() {
      badge = undefined;
      previewEl.replaceChildren();
      downloadEl.hidden = true;
      say("");
    }
  };
}
