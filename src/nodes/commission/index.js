import { createSectionSwitcher } from "../../ui/navigation.js";
import { sectionsOf } from "../../ui/dom.js";
import { agreementCode } from "../../rules/agreements.js";
import { memoCode } from "../../rules/cases.js";
import { stageOf } from "../../rules/commission.js";
import { createDocket } from "./docket.js";
import { createInternal } from "./internal.js";
import { createNcpd } from "./ncpd.js";

const INTERNAL = ["affairs.internal", "affairs.officer"];
const NCPD = { label: "NCPD", icon: "ncpd" };
const SECTIONS = [
  { id: "docket", lead: true, icon: "requests", label: "DOCKET", capability: ["affairs.view", ...INTERNAL] },
  { id: "internal", icon: "command", label: "INTERNAL AFFAIRS", capability: INTERNAL, starts: [["Open internal affairs case", "affairs.internal", "add"]] },
  { id: "external", icon: "commission", label: "EXTERNAL AFFAIRS", marked: true, capability: "affairs.view", starts: [["File agreement", "affairs.manage", "add"]] },
  { id: "correspondence", icon: "documents", label: "CORRESPONDENCE", capability: "affairs.view" },
  { id: "memoranda", within: NCPD, icon: "documents", label: "MEMORANDA", marked: true, capability: "ncpd.view", starts: [["File memo", "ncpd.file", "add"], ["File tip", "ncpd.view", "tip"]] },
  { id: "cases", within: NCPD, icon: "database", label: "JOINT CASES", marked: true, capability: "ncpd.view" },
  { id: "training", within: NCPD, icon: "instruction", label: "TRAINING SCHEDULE", capability: "ncpd.view", starts: [["Schedule shift", "ncpd.manage", "add"]] },
  { id: "roster", within: NCPD, icon: "personnel", label: "NCPD ROSTER", capability: "ncpd.manage" },
  { id: "badge", within: NCPD, icon: "badges", label: "BADGE", capability: "ncpd.view" }
];
const LOADS = { docket: "docket", internal: "internal", memoranda: "ncpd", cases: "ncpd", training: "ncpd", roster: "ncpd", badge: "ncpd" };
const LOADING = "Loading the docket…";

export function createCommission({ letters, affairs, register, pendingIn, openRecord, openEntry, rootEl, ...context }) {
  const { can, sees, clearance, getAccess } = context;
  const main = sectionsOf(rootEl);
  const ncpd = createNcpd({ ...context, sections: main, openRecord });
  const internal = createInternal({ ...context, rootEl: main.internal, openRecord, openEntry, entries: (id) => sees("register.view") && id ? register.forMember(id) : [] });
  let ready = false;
  const docket = createDocket({
    rootEl: main.docket, getAccess, openRecord,
    sources: () => ({ cases: internal.rows(), reports: internal.reports(), agreements: affairs.rows(), memos: ncpd.awaited(), notice: ready ? "" : LOADING })
  });
  const pages = { docket, internal, external: affairs, correspondence: { render: () => letters.show(main.correspondence) }, ...ncpd.pages };
  const switcher = createSectionSwitcher({
    sections: main, items: SECTIONS, can: sees, clearance,
    pendingIn: () => pendingIn("commission"),
    getCount: (id) => ({ memoranda: ncpd.awaiting, external: affairs.pending, internal: internal.pending })[id]?.(),
    onShow: (id) => pages[id]?.render?.()
  });

  return {
    get section() { return LOADS[switcher.active] ?? "affairs"; },
    loadInternal: () => Promise.all([sees("register.view") && register.load(), internal.load()]),
    loadNcpd: ncpd.load,
    async loadDocket() {
      await Promise.all([affairs.load(), internal.load(), can("ncpd.manage") && ncpd.load()]);
      ready = true;
      docket.render();
    },
    reset() {
      ready = false;
      affairs.reset();
      internal.reset();
      docket.reset();
      ncpd.reset();
      switcher.reset();
    },
    nav: switcher,
    finds: [
      { label: "Agreements", capability: "affairs.view", section: "affairs", list: () => affairs.rows().map((row) => ({ title: row.title, code: agreementCode(row.id), detail: row.party, words: [row.contact, row.lead_name], open: () => openRecord(row.id, "commission", "external") })) },
      { label: "Internal affairs cases", capability: INTERNAL, section: "internal", list: () => internal.rows().map((item) => ({ title: item.title, code: item.code, detail: stageOf(item).label, tone: stageOf(item).tone, words: item.agents.map(({ name }) => name), open: () => openRecord(item.id, "commission", "internal") })) },
      { label: "Memoranda and tips", capability: "ncpd.view", section: "ncpd", list: () => ncpd.memos().map((memo) => ({ title: memo.subject, code: memoCode(memo.id), detail: memo.filer_name, open: () => openRecord(memo.id, "commission", "memoranda") })) }
    ]
  };
}
