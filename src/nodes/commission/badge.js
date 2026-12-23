import { part, writeTo } from "../../ui/dom.js";
import { loadOwnBadge } from "../../badges/badges.js";
import { downloadPng } from "../../badges/export.js";

export function createBadge({ rootEl, getAccess }) {
  const previewEl = part(rootEl, "preview");
  const downloadEl = part(rootEl, "download");
  const say = writeTo(part(rootEl, "status"));
  let badge;
  let revision = 0;

  downloadEl.addEventListener("click", async () => {
    if (!badge || downloadEl.disabled) return;
    const current = badge;
    downloadEl.disabled = true;
    say("");
    try {
      await downloadPng(current.svgText, current.id);
    } catch (error) {
      if (badge === current) say(`Could not download the badge. ${error.message}`);
    } finally {
      if (badge === current) downloadEl.disabled = false;
    }
  });

  return {
    async render() {
      const access = getAccess();
      const id = ++revision;
      let notice = "Your rank has no badge.";
      const loaded = await loadOwnBadge(access).catch((error) => {
        notice = `Could not load your badge. ${error.message}`;
      });
      if (id !== revision || access !== getAccess()) return;
      badge = loaded;
      previewEl.innerHTML = badge?.svgText ?? "";
      previewEl.hidden = downloadEl.hidden = !badge;
      downloadEl.disabled = false;
      say(badge ? "" : notice);
    },
    reset() {
      revision += 1;
      badge = undefined;
      previewEl.replaceChildren();
      previewEl.hidden = downloadEl.hidden = true;
      say("");
    }
  };
}
