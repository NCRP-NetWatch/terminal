import { createSectionSwitcher } from "../../ui/navigation.js";
import { sectionsOf } from "../../ui/dom.js";
import { DEEP_DIVE } from "../../rules/watchtower.js";
import { categoriesOf, prepareItems } from "../../rules/armory.js";
import { createDaemonsSection } from "../depot/daemons-section.js";
import { createBreachLog } from "./breaches.js";
import { createCodexSection } from "./codex.js";

const SECTIONS = [
  { id: "blackwall", icon: "blackwall", label: "BLACKWALL BREACHES", capability: "watchtower.record" },
  { id: "codex", icon: "codex", label: "DEEP DIVE CODEX", capability: "codex.view" },
  { id: "daemons", icon: "daemon", label: "DAEMONS", capability: "armory.view" },
  { id: "deep-dive", icon: "deep-dive", label: "DEEP DIVE RECORDER", capability: "watchtower.record" }
];
const EMPTY = { items: [], daemons: [], control: false, notice: "Loading daemons…" };

export function createWellhouse({ rootEl, navEl, dialog, rpc, getAccess, can, clearance, text, getCodes, getCodex, write, reload, createRecorder }) {
  const sections = sectionsOf(rootEl);
  const data = { ...EMPTY, codex: getCodex() };
  const recorder = createRecorder(sections["deep-dive"], "wellhouse.deep-dive", "Submit deep dive traces", DEEP_DIVE);
  const breaches = createBreachLog({ rootEl: sections.blackwall, dialog, can, text, getCodes, getCodex, getUserId: () => getAccess().userId, write });
  const codex = createCodexSection({ rootEl: sections.codex, dialog, can, clearance, text, getCodex, write });
  const daemons = createDaemonsSection({ rootEl: sections.daemons, dialog, data, rpc, text, getAccess, refresh: reload, canManage: () => can("armory.manage"), canRig: () => can("armory.rig"), groups: categoriesOf("daemons"), rig: true, intro: () => "wellhouse.daemons" });
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can, clearance,
    onShow: (id) => ({ "deep-dive": recorder.ensureRows, daemons: daemons.render, codex: codex.render })[id]?.()
  });

  return {
    setData({ breachRows, agentRows, items, daemonRows }) {
      Object.assign(data, { items: prepareItems(items, [], []), daemons: daemonRows, codex: getCodex(), control: can("armory.control"), notice: "" });
      recorder.refresh();
      breaches.setData(breachRows, agentRows);
      codex.setData();
      daemons.render();
    },
    reset() {
      Object.assign(data, EMPTY, { codex: getCodex() });
      recorder.clear();
      breaches.reset();
      codex.reset();
      daemons.reset();
      switcher.reset();
    },
    pending: switcher.pending,
    show: (id) => switcher.show(navEl, id),
    hide: () => navEl.replaceChildren()
  };
}
