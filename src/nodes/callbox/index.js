import { createSectionSwitcher } from "../../ui/navigation.js";
import { sectionsOf } from "../../ui/dom.js";
import { writer } from "../../db.js";
import { createCodeBook } from "../../rules/watchtower.js";
import { createPersonnelRoster } from "../command/personnel-roster.js";
import { createCases } from "../watchtower/cases.js";
import { createMemoranda } from "./memoranda.js";
import { createTraining } from "./training.js";
import { createBadge } from "./badge.js";

const SECTIONS = [
  { id: "memoranda", icon: "documents", label: "MEMORANDA", capability: "callbox.view" },
  { id: "cases", icon: "database", label: "JOINT CASES", capability: "callbox.view" },
  { id: "training", icon: "instruction", label: "TRAINING SCHEDULE", capability: "callbox.view" },
  { id: "roster", icon: "personnel", label: "NCPD ROSTER", capability: "callbox.manage" },
  { id: "badge", icon: "badges", label: "BADGE", capability: "callbox.view" }
];
const READERS = ["callbox.view", "callbox.command"];

export function createCallbox({ rootEl, navEl, dialog, getSupabaseClient, rpc, getAccess, can, clearance, text }) {
  const sections = sectionsOf(rootEl);
  let codes = createCodeBook();
  let memos = [];
  let loadId = 0;

  const getCodes = () => codes;
  const titles = (person) => codes.all("ncpd_title").filter((title) => !title.retired || title.label === person.title).map(({ label }) => label);
  const awaiting = () => can("callbox.manage") ? memos.filter((memo) => memo.status === codes.list("memo_status")[0]?.value && getAccess().ncpdRanks.includes(memo.filer_rank)).length : 0;
  const readersField = (value) => ({ name: "readers", label: "Distribution", type: "select", value, options: READERS.filter(can).map((option) => ({ value: option, label: clearance(option).audience.replace(/\.$/, "") })), wide: true });

  async function refresh() {
    const id = ++loadId;
    const [data, caseData] = await Promise.all([rpc("callbox"), rpc("watchtower_cases")]);
    if (id !== loadId) return;
    codes = createCodeBook(data.codes);
    memos = data.memos;
    memoranda.setData(data.memos);
    training.setData(data.shifts);
    await cases.setData(caseData);
  }

  const write = writer(rpc, refresh);
  const context = { dialog, can, clearance, text, getAccess, getCodes, readersField, write };
  const memoranda = createMemoranda({ ...context, rootEl: sections.memoranda });
  const cases = createCases({ ...context, rootEl: sections.cases, getSupabaseClient, joint: true });
  const training = createTraining({ ...context, rootEl: sections.training });
  const roster = createPersonnelRoster({ rootEl: sections.roster, dialog, rpc, getAccess, args: { p_ncpd: true }, ranks: () => getAccess().assignableRanks.filter((rank) => getAccess().ncpdRanks.includes(rank)), titles, kicker: "CALLBOX // ACCESS LOG" });
  const badge = createBadge({ rootEl: sections.badge, getAccess });
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can, clearance,
    getCount: (id) => id === "memoranda" ? awaiting() : 0,
    onShow: (id) => ({ training: training.render, badge: badge.render, cases: cases.render })[id]?.()
  });

  return {
    load: () => refresh().then(() => can("callbox.manage") && roster.load()),
    async count() {
      const id = loadId;
      const data = await rpc("callbox");
      if (id !== loadId) return;
      codes = createCodeBook(data.codes);
      memos = data.memos;
    },
    reset() {
      loadId += 1;
      codes = createCodeBook();
      memos = [];
      memoranda.reset();
      cases.reset();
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
