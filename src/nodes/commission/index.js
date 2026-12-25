import { createSectionSwitcher } from "../../ui/navigation.js";
import { sectionsOf } from "../../ui/dom.js";
import { agreementCode } from "../../rules/agreements.js";
import { CASE_READERS, caseFind, memoCode } from "../../rules/cases.js";
import { writer } from "../../db.js";
import { createCases } from "../../ui/cases.js";
import { createConduct } from "./conduct.js";
import { createDocket } from "./docket.js";
import { createNcpd } from "./ncpd.js";

const NCPD = { label: "NCPD", icon: "ncpd" };
const SECTIONS = [
  { id: "docket", lead: true, icon: "requests", label: "DOCKET", capability: ["affairs.view", ...CASE_READERS] },
  { id: "cases", icon: "command", label: "CASES", capability: CASE_READERS, starts: [["Open COMMISSION case", "affairs.internal", "add"]] },
  { id: "external", icon: "commission", label: "EXTERNAL AFFAIRS", marked: true, capability: "affairs.view", starts: [["File agreement", "affairs.manage", "add"]] },
  { id: "correspondence", icon: "documents", label: "CORRESPONDENCE", capability: "affairs.view" },
  { id: "memoranda", within: NCPD, icon: "documents", label: "MEMORANDA", marked: true, capability: "ncpd.view", starts: [["File memo", "ncpd.file", "add"], ["File tip", "ncpd.view", "tip"]] },
  { id: "joint", within: NCPD, icon: "database", label: "JOINT CASES", marked: true, capability: "ncpd.view" },
  { id: "training", within: NCPD, icon: "instruction", label: "TRAINING SCHEDULE", capability: "ncpd.view", starts: [["Schedule shift", "ncpd.manage", "add"]] },
  { id: "roster", within: NCPD, icon: "personnel", label: "NCPD ROSTER", capability: "ncpd.manage" },
  { id: "badge", within: NCPD, icon: "badges", label: "BADGE", capability: "ncpd.view" }
];
const LOADS = { docket: "docket", cases: "cases", memoranda: "ncpd", joint: "ncpd", training: "ncpd", roster: "ncpd", badge: "ncpd" };
const LOADING = "Loading the docket…";

export function createCommission({ letters, affairs, register, pendingIn, openRecord, openEntry, openCase, openTarget, openGroup, peer, ensure, rootEl, ...context }) {
  const { can, sees, clearance, getAccess, rpc, paperwork } = context;
  const main = sectionsOf(rootEl);
  const ncpd = createNcpd({ ...context, sections: main, openRecord });
  const conduct = createConduct({ ...context, openEntry, entries: (id) => sees("register.view") && id ? register.forMember(id) : [] });
  const intel = () => peer("watchtower").intel;
  const cases = createCases({
    ...context, rootEl: main.cases, node: "commission", office: conduct, openRecord, openTarget, openGroup,
    openCase: (id) => cases.listed().some((item) => item.id === id) ? openRecord(id, "commission", "cases") : openCase(id),
    write: writer(rpc, () => Promise.all([loadCases(), paperwork.load()])),
    findTargetById: (id) => intel().findTargetById(id), findGroupById: (id) => intel().groupById(id), related: (item) => intel().caseTabs(item), connected: (item) => intel().caseConnections(item), toneOf: (status) => intel().getStatuses().toneOf(status),
    linkedMemo: (id) => sees("ncpd.view") && (() => openRecord(id, "commission", "memoranda"))
  });
  let ready = false;
  let loadId = 0;

  async function loadCases() {
    if (!CASE_READERS.some(sees)) return;
    const id = ++loadId;
    const [data] = await Promise.all([rpc("cases"), ensure("watchtower", "main"), sees("register.view") && register.load()]);
    if (id === loadId) await cases.setData(data);
  }
  function showCases() {
    cases.render();
    intel().prepareCases();
  }
  paperwork.listen(() => { if (main.cases.checkVisibility()) void loadCases().catch(console.error); });
  const docket = createDocket({
    rootEl: main.docket, getAccess, openRecord,
    sources: () => ({ cases: cases.listed(), reports: conduct.inbox.rows() ?? [], agreements: affairs.rows(), memos: ncpd.awaited(), notice: ready ? "" : LOADING })
  });
  const pages = { docket, cases: { render: showCases }, external: affairs, correspondence: { render: () => letters.show(main.correspondence) }, ...ncpd.pages };
  const switcher = createSectionSwitcher({
    sections: main, items: SECTIONS, can: sees, clearance,
    pendingIn: () => pendingIn("commission"),
    onShow: (id) => pages[id]?.render?.()
  });

  return {
    get section() { return LOADS[switcher.active] ?? "affairs"; },
    loadCases,
    cases: () => CASE_READERS.some(sees) ? cases.listed() : [],
    loadNcpd: ncpd.load,
    assignments: (id) => [...affairs.assignments(id), ...ncpd.assignments(id)],
    async loadDocket() {
      await Promise.all([affairs.load(), loadCases(), can("ncpd.manage") && ncpd.load()]);
      ready = true;
      docket.render();
    },
    reset() {
      ready = false;
      loadId++;
      affairs.reset();
      cases.reset();
      docket.reset();
      ncpd.reset();
      switcher.reset();
    },
    nav: switcher,
    finds: [
      { label: "Agreements", capability: "affairs.view", section: "affairs", list: () => affairs.rows().map((row) => ({ title: row.title, code: agreementCode(row.id), detail: row.party, words: [row.contact, row.lead_name], open: () => openRecord(row.id, "commission", "external") })) },
      { label: "COMMISSION cases", capability: CASE_READERS, section: "cases", list: () => cases.listed().map((item) => caseFind(item, openRecord, "commission")) },
      { label: "Memoranda and tips", capability: "ncpd.view", section: "ncpd", list: () => ncpd.memos().map((memo) => ({ title: memo.subject, code: memoCode(memo.id), detail: memo.filer_name, open: () => openRecord(memo.id, "commission", "memoranda") })) }
    ]
  };
}
