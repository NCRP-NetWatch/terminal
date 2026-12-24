import { createSectionSwitcher } from "../../ui/navigation.js";
import { sectionsOf } from "../../ui/dom.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { reportKey } from "../../rules/commission.js";
import { formatCents, personLabel, recordCode } from "../../rules/format.js";
import { createBudget } from "./budget.js";
import { DATAFORT_READERS, createDatafort } from "./datafort.js";
import { createPersonnelRoster } from "../../ui/personnel-roster.js";
import { createClassifications } from "./classifications.js";
import { createRegister } from "./register.js";
import { createAffairs } from "../commission/affairs.js";
import { createCommission } from "../commission/index.js";
import { createCorrespondence } from "../collator/documents.js";
import { createCollator } from "../collator/index.js";

const SECTIONS = [
  { id: "personnel", icon: "personnel", label: "PERSONNEL ROSTER", capability: "personnel.view" },
  { id: "register", icon: "documents", label: "REGISTER", capability: "register.view", starts: [["File register entry", "register.write", "add"]] },
  { id: "budget", icon: "budget-ledger", label: "BUDGET", capability: ["budget.view", "budget.request", "budget.manage"], starts: [["File purchase", ["budget.request", "budget.manage"], "add"], ["Open fund", "budget.manage", "open-fund"]] },
  { id: "classifications", icon: "maintenance", label: "CLASSIFICATIONS", capability: "documents.view" },
  { id: "datafort", icon: "depot-log", label: "DATAFORT LOGS", capability: DATAFORT_READERS },
  { id: "collator", icon: "collator", label: "COLLATOR", capability: "node.collator", group: true }
];

export function createCommandNode({ viewEl, subNavEl, subnodeNavEl, ncpdNavEl, subnodes, dialog, activeNodeNames, table, readRows, rpc, getAccess, can, sees, clearance, text, peer, ensure, open, openCase, openTarget, openGroup, lists, documents, paperwork, images, history, pendingIn, personnel: files }) {
  const sections = sectionsOf(viewEl);
  const budget = createBudget({ rootEl: sections.budget, dialog, table, readRows, rpc, getAccess, can, sees, personnel: files, activeNodeNames, onLoad: () => { if (!viewEl.hidden) switcher.show(subNavEl); } });
  const affairs = createAffairs({ documents, paperwork, personnel: files, getAccess, rootEl: sectionsOf(sections.commission).external, dialog, rpc, can, peer, openGroup, openTarget, open, openLetter: (id) => commission.openLetter(id), composeLetter: (id) => letters.compose({ agreement_id: id }) });
  const letters = createCorrespondence({ rootEl: sectionsOf(sections.collator).correspondence, dialog, feed: documents, rpc, getAccess, can, affairs,
    openAgreement: (id) => commission.openRecord("external", id)
  });
  const classifications = createClassifications({ rootEl: sections.classifications, getAccess, can, lists });
  const datafort = createDatafort({ rootEl: sections.datafort, rpc, can, sees, peer, ensure, openCase, openTarget, dialog, text, personnel: files, openers: {
    internal: async (id) => openInternal(id),
    register: (id) => openRegister(id),
    async agreement(id) { await ensure("command", "affairs"); commission.openRecord("external", id); }
  } });
  const personnel = (id) => files.canOpen(id) && {
    label: "Open personnel file",
    open: () => files.open(id)
  };
  const submissions = () => paperwork.records().filter((row) => row.can_decide);
  const openEntry = (entry) => { dialog.close(); open("command", "register"); register.reveal(entry); };
  async function openRegister(id) {
    await ensure("command", "register");
    openEntry(register.find(id));
  }
  const openInternal = (key) => { dialog.close(); commission.openRecord("internal", key); };
  const register = createRegister({ rootEl: sections.register, dialog, rpc, can, text, getAccess, openCase, reloadRoster: () => roster.load(), personnel: files });
  const commission = createCommission({ affairs, letters, register, pendingIn, paperwork, open, openEntry, openCase, personnel: files, rootEl: sections.commission, navEl: [subnodeNavEl, ncpdNavEl], dialog, images, history, rpc, getAccess, can, sees, clearance, text });
  const collator = createCollator({ paperwork, letters, rootEl: sections.collator, navEl: subnodeNavEl, dialog, rpc, getAccess, can, clearance, text, documents });
  const inners = { commission, collator };
  const hideInners = () => Object.values(inners).forEach((controller) => controller.hide());
  const switcher = createSectionSwitcher({
    sections,
    items: [...SECTIONS, ...subnodes],
    can: sees, clearance,
    pendingIn: () => pendingIn("command"),
    getCount: (id) => id === "budget" ? budget.getPending() : id === "personnel" && roster.loaded() ? roster.awaiting() + submissions().length : undefined,
    onShow: (id, section) => {
      for (const [name, controller] of Object.entries(inners)) if (name !== id) controller.hide();
      if (inners[id]) return inners[id].show(section);
      if (id === "budget") budget.render();
      if (id === "classifications") classifications.render();
      if (id === "datafort") datafort.render();
      if (id === "register") register.render();
    }
  });

  const loads = {
    personnel: () => Promise.all([register.load(), roster.load()]).then(roster.refresh),
    register: () => register.load(),
    budget: budget.load,
    datafort: () => datafort.reload(),
    docket: () => commission.loadDocket(),
    internal: () => commission.loadInternal(),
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
          open() { open("commission", "external"); affairs.reveal(row.agreement_id); }
        }
      });
      paperwork.connect("personnel", {
        destination: route("Choose agent", "command", "personnel", "personnel.view"),
        source: (row) => personnel(row.subject)
      });
      for (const flow of ["intake", "notice", "answer", "review", "decision", "appeal"]) paperwork.connect(flow, {
        destination: () => (sees("affairs.internal") || can("affairs.officer")) && flow !== "intake" && { label: "Internal Affairs", open: () => open("commission", "internal") },
        source: (row) => row.subject !== getAccess().userId && (row.internal_id || (flow === "intake" && sees("affairs.internal"))) && {
          label: row.internal_id ? "Open internal affairs case" : "Open report",
          open: () => openInternal(row.internal_id ?? reportKey(row.id))
        }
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
    loadRegister: () => ensure("command", "register"),
    registerEntries: register.forMember,
    appointment: register.appointment,
    pending: switcher.pending,
    pages: () => [...switcher.pages(), ...can("node.collator") ? collator.pages().map((page) => ({ ...page, within: "COLLATOR", path: ["collator", page.id] })) : []],
    path: () => [switcher.active, ...inners[switcher.active]?.path() ?? []],
    finds: [
      { label: "Personnel", capability: "personnel.view", section: "personnel", list: () => roster.all().filter((person) => files.canOpen(person.user_id)).map((person) => ({ title: personLabel(person.agent_name), code: "AGENT", detail: person.rank ?? "Unassigned", open: () => files.open(person.user_id) })) },
      { label: "Register entries", capability: "register.view", section: "register", list: () => register.all().map((entry) => ({ title: entry.title, code: recordCode("REG", entry.id), detail: [entry.subject_name, getWorldDateLabel(entry.effective_at)].filter(Boolean).join(" · "), words: [entry.authority], open: () => openEntry(entry) })) },
      { label: "Funds", capability: "budget.view", section: "budget", list: () => budget.funds().map((fund) => ({ title: fund.fund_code, code: "FUND", detail: [fund.node, fund.available !== undefined && `${formatCents(fund.available)} available`].filter(Boolean).join(" · "), open: () => { open("command", "budget"); budget.reveal(fund.fund_code); } })) },
      ...commission.finds
    ],
    openDocument(doc) {
      open("command", "collator", doc.letterhead ? "correspondence" : "documents");
      (doc.letterhead ? letters.open : collator.openDocument)(doc.id);
    },
    subnodes: { commission: { pending: commission.pending, pages: commission.pages } },
    show: (id, section) => switcher.show(subNavEl, id, section),
    hide: hideInners
  };
}
