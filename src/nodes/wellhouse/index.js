import { createSectionSwitcher } from "../../ui/navigation.js";
import { sectionsOf } from "../../ui/dom.js";
import { rowsIf } from "../../db.js";
import { prepareItems } from "../../rules/armory.js";
import { createBreachLog } from "./breaches.js";
import { createCodexSection } from "./codex.js";
import { createDaemonsSection } from "./daemons.js";

const SECTIONS = [
  { id: "codex", icon: "codex", label: "DEEP DIVE CODEX", capability: "codex.view" },
  { id: "daemons", icon: "daemon", label: "DAEMONS", capability: "armory.view" },
  { id: "blackwall", icon: "blackwall", label: "BLACKWALL BREACHES", capability: "watchtower.record", starts: [["Record breach", "watchtower.record", "add"]] }
];
const EMPTY = { items: [], daemons: [], control: false, notice: "Loading daemons…" };

export function createWellhouse({ rootEl, navEl, dialog, rpc, getAccess, can, sees, clearance, text, getCodes, getCodex, getCases, openCase, write }) {
  const sections = sectionsOf(rootEl);
  const data = { ...EMPTY, codex: getCodex() };
  let log;
  let loadId = 0;
  const breaches = createBreachLog({ rootEl: sections.blackwall, dialog, can, text, getCodes, getCodex, getCases, openCase, getUserId: () => getAccess().userId, write });
  const codex = createCodexSection({ rootEl: sections.codex, dialog, can, clearance, text, getCodex, write });
  const daemons = createDaemonsSection({ rootEl: sections.daemons, dialog, data, rpc, text, getAccess, refresh: load, canManage: () => can("armory.manage"), canRig: () => can("armory.rig"), intro: () => "wellhouse.daemons" });
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can: sees, clearance,
    onShow: (id) => ({ daemons: daemons.render, codex: codex.render })[id]?.()
  });

  async function load() {
    const id = ++loadId;
    const [breachRows, agentRows, items, daemonRows] = await Promise.all([
      ...["watchtower_breaches", "watchtower_agents"].map((name) => rowsIf(sees("watchtower.record"), () => rpc(name))),
      ...["armory_items", "armory_daemons"].map((name) => rowsIf(can("armory.view"), () => rpc(name)))
    ]);
    if (id !== loadId) return;
    log = [breachRows, agentRows];
    Object.assign(data, { items: prepareItems(items, [], []), daemons: daemonRows, control: can("armory.control"), notice: "" });
    refresh();
  }

  function refresh() {
    data.codex = getCodex();
    if (log) breaches.setData(...log);
    codex.setData();
    daemons.render();
  }

  return {
    load,
    refresh,
    reset() {
      loadId += 1;
      log = undefined;
      Object.assign(data, EMPTY, { codex: getCodex() });
      breaches.reset();
      codex.reset();
      daemons.reset();
      switcher.reset();
    },
    pending: switcher.pending,
    pages: switcher.pages,
    path: () => [switcher.active],
    show: (id) => switcher.show(navEl, id)
  };
}
