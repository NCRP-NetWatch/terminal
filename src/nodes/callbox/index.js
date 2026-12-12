import { createSectionSwitcher } from "../../ui/navigation.js";
import { sectionsOf } from "../../ui/dom.js";
import { writer } from "../../db.js";
import { createCodeBook } from "../../rules/watchtower.js";
import { createPersonnelRoster } from "../command/personnel-roster.js";
import { createMemoranda } from "./memoranda.js";
import { createSharedIntel } from "./intel.js";
import { createTraining } from "./training.js";
import { createBadge } from "./badge.js";

const SECTIONS = [
  { id: "badge", icon: "badges", label: "BADGE", capability: "callbox.view" },
  { id: "memoranda", icon: "documents", label: "MEMORANDA", capability: "callbox.view" },
  { id: "intel", icon: "database", label: "SHARED INTEL", capability: "callbox.view" },
  { id: "training", icon: "instruction", label: "TRAINING SCHEDULE", capability: "callbox.view" },
  { id: "roster", icon: "personnel", label: "NCPD ROSTER", capability: "callbox.manage" }
];
const READERS = ["callbox.view", "callbox.command"];
export const readersField = ({ can, clearance }, value) => ({ name: "readers", label: "Distribution", type: "select", value, options: READERS.filter(can).map((option) => ({ value: option, label: clearance(option).audience.replace(/\.$/, "") })), wide: true });

export function createCallbox({ rootEl, navEl, dialog, rpc, getAccess, can, clearance, text }) {
  const sections = sectionsOf(rootEl);
  let codes = createCodeBook();
  let memos = [];
  let loadId = 0;

  const getCodes = () => codes;
  const titles = () => codes.list("ncpd_title").map(({ label }) => label);
  const awaiting = () => can("callbox.manage") ? memos.filter((memo) => memo.status === codes.list("memo_status")[0]?.value && getAccess().ncpdRanks.includes(memo.filer_rank)).length : 0;

  async function refresh() {
    const id = ++loadId;
    const data = await rpc("callbox");
    if (id !== loadId) return;
    codes = createCodeBook(data.codes);
    memos = data.memos;
    memoranda.setData(data.memos);
    intel.setData(data.shares, data.files, data.briefs);
    training.setData(data.shifts);
  }

  const write = writer(rpc, refresh);
  const context = { dialog, can, clearance, text, getAccess, getCodes, readersField: (value) => readersField({ can, clearance }, value), write };
  const memoranda = createMemoranda({ ...context, rootEl: sections.memoranda });
  const intel = createSharedIntel({ ...context, rootEl: sections.intel });
  const training = createTraining({ ...context, rootEl: sections.training });
  const roster = createPersonnelRoster({ rootEl: sections.roster, dialog, rpc, getAccess, args: { p_ncpd: true }, ranks: () => getAccess().assignableRanks.filter((rank) => getAccess().ncpdRanks.includes(rank)), titles, kicker: "CALLBOX // ACCESS LOG" });
  const badge = createBadge({ rootEl: sections.badge, getAccess });
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can, clearance,
    getCount: (id) => id === "memoranda" ? awaiting() : 0,
    onShow: (id) => id === "training" ? training.render() : id === "badge" && badge.render()
  });

  return {
    load: () => Promise.all([refresh(), can("callbox.manage") && roster.load()]),
    reset() {
      loadId += 1;
      codes = createCodeBook();
      memos = [];
      memoranda.reset();
      intel.reset();
      training.reset();
      roster.reset();
      badge.reset();
      switcher.reset();
    },
    pending: switcher.pending,
    show: (id) => switcher.show(navEl, id),
    hide: () => navEl.replaceChildren()
  };
}
