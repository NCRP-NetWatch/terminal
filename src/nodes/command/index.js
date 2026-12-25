import { createSectionSwitcher } from "../../ui/navigation.js";
import { sectionsOf } from "../../ui/dom.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { CASE_READERS } from "../../rules/cases.js";
import { formatCents, personLabel, recordCode } from "../../rules/format.js";
import { paperCode } from "../../rules/paperwork.js";
import { createBudget } from "./budget.js";
import { DATAFORT_READERS, createDatafort } from "./datafort.js";
import { createPersonnelRoster } from "../../ui/personnel-roster.js";
import { createClassifications } from "./classifications.js";
import { createOverview } from "./overview.js";
import { createRegister } from "./register.js";
import { createAffairs } from "../commission/affairs.js";
import { createCommission } from "../commission/index.js";
import { createCorrespondence } from "../collator/documents.js";
import { createCollator } from "../collator/index.js";

const SECTIONS = [
  { id: "overview", lead: true, icon: "projection", label: "OVERVIEW", capability: "personnel.view" },
  { id: "personnel", icon: "personnel", label: "PERSONNEL ROSTER", capability: "personnel.view" },
  { id: "register", icon: "documents", label: "REGISTER", capability: "register.view", starts: [["File register entry", "register.write", "add"]] },
  { id: "budget", icon: "budget-ledger", label: "BUDGET", capability: ["budget.view", "budget.request", "budget.manage"], starts: [["File purchase", ["budget.request", "budget.manage"], "add"], ["Open fund", "budget.manage", "open-fund"]] },
  { id: "classifications", icon: "maintenance", label: "CLASSIFICATIONS", capability: "documents.view" },
  { id: "datafort", icon: "depot-log", label: "DATAFORT LOGS", capability: DATAFORT_READERS },
  { id: "collator", icon: "collator", label: "COLLATOR", capability: "node.collator", inner: true }
];

export function createCommandNode({ viewEl, subnodes, dialog, activeNodeNames, table, readRows, rpc, getAccess, can, sees, clearance, text, peer, ensure, atHand, open, openRecord, openCase, openTarget, openGroup, lists, documents, paperwork, images, history, pendingIn, personnel: files }) {
  const sections = sectionsOf(viewEl);
  const budget = createBudget({ rootEl: sections.budget, dialog, table, readRows, rpc, getAccess, can, sees, openRecord, personnel: files, activeNodeNames, onLoad: () => { if (!viewEl.hidden) switcher.show(); } });
  const affairs = createAffairs({ documents, paperwork, personnel: files, getAccess, rootEl: sectionsOf(sections.commission).external, dialog, rpc, can, peer, openGroup, openTarget, openRecord, openLetter: (id) => openRecord(id, "commission", "correspondence"), composeLetter: (id) => letters.compose({ agreement_id: id }) });
  const letters = createCorrespondence({ rootEl: sectionsOf(sections.collator).correspondence, pages: [sections.collator, sections.commission].map((el) => sectionsOf(el).correspondence), dialog, feed: documents, rpc, getAccess, can, affairs,
    openAgreement: (id) => openRecord(id, "commission", "external")
  });
  const classifications = createClassifications({ rootEl: sections.classifications, getAccess, can, lists });
  const datafort = createDatafort({ rootEl: sections.datafort, rpc, can, sees, peer, ensure, openCase, openTarget, dialog, text, personnel: files, openers: {
    internal: (id) => openRecord(id, "commission", "cases"),
    register: (id) => openRegister(id),
    async agreement(id) { await ensure("command", "affairs"); openRecord(id, "commission", "external"); }
  } });
  const personnel = (id) => files.canOpen(id) && {
    label: "Open personnel file",
    open: () => files.open(id)
  };
  const submissions = () => paperwork.records().filter((row) => row.can_decide);
  const openEntry = ({ id }) => openRecord(id, "command", "register");
  async function openRegister(id) {
    await ensure("command", "register");
    openEntry(register.find(id));
  }
  const register = createRegister({ rootEl: sections.register, dialog, rpc, can, text, getAccess, openCase, reloadRoster: () => roster.load(), personnel: files });
  const commission = createCommission({ affairs, letters, register, pendingIn, paperwork, openRecord, openEntry, openCase, openTarget, openGroup, peer, ensure, personnel: files, rootEl: sections.commission, dialog, images, history, rpc, getAccess, can, sees, clearance, text });
  const collator = createCollator({ paperwork, letters, rootEl: sections.collator, dialog, rpc, getAccess, can, clearance, text, documents });
  const overview = createOverview({ rootEl: sections.overview, rpc, can, sees, peer, ensure, openRecord, openCase, personnel: files, affairs, commissionCases: commission.cases });
  const switcher = createSectionSwitcher({
    sections,
    items: [...SECTIONS, ...subnodes],
    inners: { commission, collator },
    can: sees, clearance,
    pendingIn: () => pendingIn("command"),
    onShow: (id) => ({ budget, classifications, datafort, overview, register })[id]?.render()
  });

  const loads = {
    overview: () => overview.load(),
    personnel: () => Promise.all([register.load(), roster.load()]).then(roster.refresh),
    register: () => register.load(),
    budget: budget.load,
    datafort: () => datafort.reload(),
    docket: () => commission.loadDocket(),
    cases: () => commission.loadCases(),
    affairs: () => affairs.load(),
    ncpd: () => commission.loadNcpd(),
    collator: () => affairs.load()
  };

  const roster = createPersonnelRoster({ submissions, personnel: files, entriesOf: (person) => register.forMember(person.user_id), rootEl: sections.personnel, rpc, getAccess });
  paperwork.listen(roster.refresh);
  return {
    get section() { return switcher.active === "commission" ? commission.section : switcher.active; },
    load: (section) => loads[section]?.(),
    reset() {
      overview.reset();
      roster.reset();
      register.reset();
      datafort.reset();
      budget.reset();
      letters.reset();
      commission.reset();
      collator.reset();
      switcher.reset();
    },
    connect() {
      affairs.connect();
      const route = (label, node, section, capability) => () => sees(capability) && { label, open: () => open(node, section) };
      paperwork.connect("agreement", {
        destination: route("Choose agreement", "commission", "external", "affairs.view"),
        source: (row) => can("affairs.view") && {
          label: "Open agreement",
          open: () => openRecord(row.agreement_id, "commission", "external")
        }
      });
      paperwork.connect("personnel", {
        destination: route("Choose agent", "command", "personnel", "personnel.view"),
        source: (row) => personnel(row.subject)
      });
      for (const flow of ["intake", "notice", "answer", "review", "decision", "appeal"]) paperwork.connect(flow, {
        destination: () => CASE_READERS.some(sees) && flow !== "intake" && { label: "Choose case", open: () => open("commission", "cases") },
        source: (row) => row.internal_id ? { label: "Open case", open: () => openRecord(row.internal_id, "commission", "cases") }
          : row.subject !== getAccess().userId && flow === "intake" && sees("affairs.internal") && { label: "Open report", open: () => openRecord(paperCode(row.id), "commission", "cases") }
      });
      paperwork.connect("case", {
        destination: route("Choose case", "watchtower", "cases", "watchtower.refer"),
        source: (row) => sees("watchtower.refer") && { label: "Open case", open: () => openCase(row.case_id) }
      });
      paperwork.connect("trace", {
        destination: route("Choose trace", "watchtower", "database", "watchtower.view"),
        source: (row) => sees("watchtower.note") && {
          label: "Open target file",
          open: () => openTarget(row.target_id)
        }
      });
    },
    openRegister,
    assignments: commission.assignments,
    loadRegister: () => atHand("command", "register"),
    registerEntries: register.forMember,
    appointment: register.appointment,
    nav: switcher,
    finds: [
      { label: "Personnel", capability: "personnel.view", section: "personnel", list: () => roster.all().filter((person) => files.canOpen(person.user_id)).map((person) => ({ title: personLabel(person.agent_name), code: "AGENT", detail: person.rank ?? "Unassigned", open: () => files.open(person.user_id) })) },
      { label: "Register entries", capability: "register.view", section: "register", list: () => register.all().map((entry) => ({ title: entry.title, code: recordCode("REG", entry.id), detail: [entry.subject_name, getWorldDateLabel(entry.effective_at)].filter(Boolean).join(" · "), words: [entry.authority], open: () => openEntry(entry) })) },
      { label: "Funds", capability: "budget.view", section: "budget", list: () => budget.funds().map((fund) => ({ title: fund.fund_code, code: "FUND", detail: [fund.node, fund.available !== undefined && `${formatCents(fund.available)} available`].filter(Boolean).join(" · "), open: () => openRecord(fund.fund_code, "command", "budget") })) },
      ...commission.finds
    ],
    openDocument: (doc) => openRecord(doc.id, "command", "collator", doc.letterhead ? "correspondence" : "documents"),
    subnodes: { commission }
  };
}
