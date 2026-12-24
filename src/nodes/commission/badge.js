import { part, writeTo } from "../../ui/dom.js";
import { verifiedDownload } from "../../ui/markdown.js";
import { loadOwnBadge } from "../../badges/badges.js";
import { downloadPng } from "../../badges/export.js";

export function createBadge({ rootEl, getAccess }) {
  const previewEl = part(rootEl, "preview");
  const toolsEl = part(rootEl, "tools");
  const say = writeTo(part(rootEl, "status"));
  let revision = 0;

  function draw(badge, notice = "") {
    previewEl.innerHTML = badge?.svgText ?? "";
    previewEl.hidden = !badge;
    toolsEl.replaceChildren(...(badge ? [verifiedDownload("Download badge", () => downloadPng(badge.svgText, badge.id))] : []));
    say(notice);
  }

  return {
    async render() {
      const access = getAccess();
      const id = ++revision;
      let notice = "Your rank has no badge.";
      const badge = await loadOwnBadge(access).catch((error) => { notice = `Could not load your badge. ${error.message}`; });
      if (id === revision && access === getAccess()) draw(badge, badge ? "" : notice);
    },
    reset() {
      revision += 1;
      draw();
    }
  };
}
