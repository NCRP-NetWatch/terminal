import { createSectionSwitcher } from "../../ui/navigation.js";
import { sectionsOf } from "../../ui/dom.js";
import { writer } from "../../db.js";
import { createCodeBook } from "../../rules/watchtower.js";
import { createPersonnelRoster } from "../command/personnel-roster.js";
import { createCases } from "../watchtower/cases.js";
import { createMemoranda } from "./memoranda.js";
import { createTraining } from "./training.js";
import { createCorrespondence } from "../collator/documents.js";
import { createBadge } from "./badge.js";

const SECTIONS = [
  { id: "agreements", icon: "documents", label: "AGREEMENTS", capability: "affairs.view" },
  { id: "correspondence", icon: "requests", label: "CORRESPONDENCE", capability: "affairs.view" },
  { id: "ncpd", icon: "callbox", label: "NCPD", capability: ["callbox.view", "callbox.manage"], group: true }
];

const NCPD = [
  { id: "memoranda", icon: "documents", label: "MEMORANDA", capability: "callbox.view" },
  { id: "cases", icon: "database", label: "JOINT CASES", capability: "callbox.view" },
  { id: "training", icon: "instruction", label: "TRAINING SCHEDULE", capability: "callbox.view" },
  { id: "roster", icon: "personnel", label: "NCPD ROSTER", capability: "callbox.manage" },
  { id: "badge", icon: "badges", label: "BADGE", capability: "callbox.view" }
];

export function createCallbox({ paperwork, documents, affairs, rootEl, navEl, dialog, getSupabaseClient, rpc, getAccess, can, clearance, text }) {
  const main = sectionsOf(rootEl);
  const sections = sectionsOf(main.ncpd);
  const policeNav = main.ncpd.querySelector("nav");
  let requestedPage;
  let codes = createCodeBook();
  let memos = [];
  let loadId = 0;

  const getCodes = () => codes;
  const titles = (person) => codes.all("ncpd_title").filter((title) => !title.retired || title.label === person.title).map(({ label }) => label);
  const awaiting = () => can("callbox.manage") ? memos.filter((memo) => memo.status === codes.list("memo_status")[0]?.value && getAccess().ncpdRanks.includes(memo.filer_rank)).length : 0;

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
  const context = { dialog, can, clearance, text, getAccess, getCodes, write };
  const memoranda = createMemoranda({ ...context, rootEl: sections.memoranda });
  const cases = createCases({ ...context, paperwork, rootEl: sections.cases, getSupabaseClient, joint: true });
  const training = createTraining({ ...context, rootEl: sections.training });
  const roster = createPersonnelRoster({ rootEl: sections.roster, dialog, rpc, getAccess, args: { p_ncpd: true }, ranks: () => getAccess().assignableRanks.filter((rank) => getAccess().ncpdRanks.includes(rank)), titles, kicker: "CALLBOX // ACCESS LOG" });
  const badge = createBadge({ rootEl: sections.badge, getAccess });
  const letters = createCorrespondence({ rootEl: main.correspondence, dialog, feed: documents, rpc, getAccess, place: "CALLBOX", can, affairs,
    afterSave: affairs.load, back: (id) => { switcher.show(navEl, "agreements"); affairs.reveal(id); } });
  const police = createSectionSwitcher({
    sections, items: NCPD, can, clearance, allowPlacement: false,
    getCount: (id) => id === "memoranda" ? awaiting() : 0,
    onShow: (id) => ({ training: training.render, badge: badge.render, cases: cases.render })[id]?.()
  });
  const switcher = createSectionSwitcher({
    sections: main,
    items: SECTIONS,
    can, clearance,
    getCount: (id) => id === "ncpd" ? awaiting() : id === "agreements" ? affairs.pending() : 0,
    onShow: (id) => {
      if (id !== "correspondence") letters.hide();
      if (id === "ncpd") police.show(policeNav, requestedPage);
      if (id === "correspondence") letters.show();
      if (id === "agreements") affairs.render();
    }
  });

  return {
    openLetter: (id) => { switcher.show(navEl, "correspondence"); letters.open(id); },
    composeLetter: (id) => { switcher.show(navEl, "correspondence"); letters.compose({ agreement_id: id }); },
    load: () => Promise.all([affairs.load(), can("callbox.view") && refresh(), can("callbox.manage") && roster.load()]),
    reset() {
      loadId += 1;
      codes = createCodeBook();
      memos = [];
      letters.reset();
      affairs.reset();
      memoranda.reset();
      cases.reset();
      training.reset();
      roster.reset();
      badge.reset();
      police.reset();
      switcher.reset();
    },
    pending: (counts) => [...switcher.pending(counts).filter(({ id }) => id !== "ncpd"), ...police.pending(counts)],
    show(id) {
      requestedPage = NCPD.some((item) => item.id === id) ? id : undefined;
      switcher.show(navEl, requestedPage ? "ncpd" : id);
      requestedPage = undefined;
    },
    hide: () => { letters.hide(); navEl.replaceChildren(); }
  };
}
