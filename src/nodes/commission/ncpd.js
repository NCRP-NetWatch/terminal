import { createSectionSwitcher } from "../../ui/navigation.js";
import { sectionsOf } from "../../ui/dom.js";
import { writer } from "../../db.js";
import { createCodeBook } from "../../rules/watchtower.js";
import { createPersonnelRoster } from "../../ui/personnel-roster.js";
import { createCases } from "../../ui/cases.js";
import { createMemoranda } from "./memoranda.js";
import { createTraining } from "./training.js";
import { createBadge } from "./badge.js";

const PAGES = [
  { id: "memoranda", icon: "documents", label: "MEMORANDA", capability: "ncpd.view" },
  { id: "cases", icon: "database", label: "JOINT CASES", capability: "ncpd.view" },
  { id: "training", icon: "instruction", label: "TRAINING SCHEDULE", capability: "ncpd.view" },
  { id: "roster", icon: "personnel", label: "NCPD ROSTER", capability: "ncpd.manage" },
  { id: "badge", icon: "badges", label: "BADGE", capability: "ncpd.view" }
];

export function createNcpd({ rootEl, dialog, images, rpc, getAccess, can, sees, clearance, text, paperwork, personnel }) {
  const sections = sectionsOf(rootEl);
  const nav = rootEl.querySelector("nav");
  let codes = createCodeBook();
  let memos;
  let loadId = 0;

  const getCodes = () => codes;
  const titles = (person) => codes.all("ncpd_title").filter((title) => !title.retired || title.label === person.title).map(({ label }) => label);
  const isAwaited = (memo) => memo.status === codes.list("memo_status")[0]?.value && getAccess().ncpdRanks.includes(memo.filer_rank);
  const awaiting = () => can("ncpd.manage") ? memos?.filter(isAwaited).length : 0;

  async function refresh() {
    const id = ++loadId;
    const [data, caseData] = await Promise.all([rpc("commission_ncpd"), rpc("watchtower_cases")]);
    if (id !== loadId) return;
    codes = createCodeBook(data.codes);
    memos = data.memos;
    await cases.setData(caseData);
    if (id !== loadId) return;
    memoranda.setData(data.memos);
    training.setData(data.shifts);
  }

  const write = writer(rpc, refresh);
  const context = { dialog, can, sees, clearance, text, getAccess, getCodes, write };
  const memoranda = createMemoranda({ ...context, rootEl: sections.memoranda, linkedCase: (id) => cases.all().some((row) => row.joint && row.id === id) && (() => { cases.reveal(id); show("cases"); }) });
  const cases = createCases({ ...context, paperwork, rootEl: sections.cases, images, joint: true, linkedMemo: (id) => memos?.some((m) => m.id === id) && (() => { memoranda.reveal(id); show("memoranda"); }) });
  const training = createTraining({ ...context, rootEl: sections.training });
  const roster = createPersonnelRoster({ rootEl: sections.roster, personnel, rpc, getAccess, ncpd: true, ranks: () => getAccess().assignableRanks.filter((rank) => getAccess().ncpdRanks.includes(rank)), titles });
  const badge = createBadge({ rootEl: sections.badge, getAccess });
  const pages = createSectionSwitcher({
    sections, items: PAGES, can: sees, clearance, allowPlacement: false,
    getCount: (id) => id === "memoranda" ? awaiting() : undefined,
    onShow: (id) => ({ training: training.render, badge: badge.render, cases: cases.render })[id]?.()
  });
  const show = (id) => pages.show(nav, id);

  return {
    show, awaiting, pending: pages.pending,
    awaited: () => can("ncpd.manage") ? memos?.filter(isAwaited) ?? [] : [],
    reveal(id) { memoranda.reveal(id); show("memoranda"); },
    includes: (id) => PAGES.some((page) => page.id === id),
    load: () => Promise.all([can("ncpd.view") && refresh(), sees("ncpd.manage") && roster.load()]),
    reset() {
      loadId++;
      codes = createCodeBook();
      memos = undefined;
      memoranda.reset();
      training.reset();
      cases.reset();
      roster.reset();
      badge.reset();
      pages.reset();
      nav.replaceChildren();
    }
  };
}
