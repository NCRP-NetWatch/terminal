import { createSectionSwitcher } from "../../ui/navigation.js";
import { blockHeading, sectionsOf } from "../../ui/dom.js";
import { notesList } from "../../ui/dialog.js";
import { writer } from "../../db.js";
import { createCodeBook } from "../../rules/watchtower.js";
import { toOptions } from "../../rules/format.js";
import { IN_FORCE, agreementCode, agreementTitle, reviewDue } from "../../rules/collator.js";import { createAgreements } from "./agreements.js";
import { createBadgeSection } from "./badge-section.js";
import { createClassifications } from "./classifications.js";
import { createDocumentsSection } from "../academy/documents.js";
import { NODES } from "../../access.js";
import { shortCode } from "../../ui/navigation.js";

const SECTIONS = [
  { id: "agreements", icon: "documents", label: "AGREEMENTS", capability: "collator.view" },
  { id: "documents", icon: "documents", label: "DOCUMENTS", capability: "documents.manage" },
  { id: "correspondence", icon: "requests", label: "CORRESPONDENCE", capability: "documents.view" },
  { id: "classifications", icon: "maintenance", label: "CLASSIFICATIONS", capability: "classifications.manage" },
  { id: "badges", icon: "badges", label: "BADGE CUSTOMIZER", capability: "badges.view" }
];
const EMPTY = { codes: createCodeBook(), agreements: [], groups: [], agents: [], notice: "Loading agreements…" };

export function createCollator({ rootEl, navEl, dialog, rpc, getAccess, can, clearance, text, peer, ensure, open, lists, documents: feed }) {
  const sections = sectionsOf(rootEl);
  let data = EMPTY;
  let loadId = 0;

  async function refresh() {
    if (!can("collator.view")) return;
    const id = ++loadId;
    const next = await rpc("collator");
    if (id !== loadId) return;
    data = { ...next, codes: createCodeBook(next.codes), notice: "" };
    agreements.render();
  }

  const write = writer(rpc, refresh);
  const show = (section) => open("collator", section);
  const letters = createDocumentsSection({
    rootEl: sections.correspondence, dialog, feed, rpc, getAccess, letters: true, place: "COLLATOR",
    canManage: () => can("collator.manage"),
    agreements: () => toOptions(data.agreements, agreementTitle),
    onLoad: (_, first) => first || data.notice || refresh().catch(console.error)
  });
  const places = NODES.filter((node) => node.id !== "collator").map((node) => ({ value: node.id, label: `${shortCode(node.code)} ${node.title}` }));
  const documents = createDocumentsSection({ rootEl: sections.documents, dialog, feed, rpc, getAccess, place: "the Terminal", places, canManage: () => can("documents.manage") });
  feed.setEditor(documents.edit);
  const openLetter = (id) => { dialog.close(); show("correspondence"); letters.open(id); };
  const composeLetter = (agreement) => { dialog.close(); show("correspondence"); letters.compose({ agreement_id: agreement }); };
  const openGroup = (group) => peer("watchtower").intel.openGroup(group);
  async function openTarget(id) {
    await ensure("watchtower");
    const intel = peer("watchtower").intel;
    const record = intel.findTargetById(id);
    if (record) intel.openTarget(record);
  }
  const agreements = createAgreements({ rootEl: sections.agreements, dialog, can, clearance, text, write, getData: () => data, openLetter, composeLetter, openGroup, openTarget });
  const badges = createBadgeSection({ rootEl: sections.badges, canExport: () => can("badges.export"), text, getAccess });
  const classifications = createClassifications({ rootEl: sections.classifications, rpc, lists });
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can, clearance,
    getCount: (id) => id === "agreements" ? data.agreements.filter((row) => reviewDue(row)).length : 0,
    onShow: (id) => {
      letters.hide();
      documents.hide();
      ({ agreements: agreements.render, badges: badges.show, correspondence: letters.show, documents: documents.show, classifications: classifications.render })[id]?.();
    }
  });

  const agreementNote = (row) => ({ title: agreementTitle(row), text: row.purpose ?? "", meta: data.codes.label("agreement_status", row.status), onOpen: () => { dialog.close(); show("agreements"); agreements.reveal(row.id); }, openLabel: `Open ${agreementCode(row.id)}` });
  const visible = (keep) => can("collator.view") ? data.agreements.filter(keep) : [];
  const groupBlock = (group) => {
    const rows = visible((row) => row.group_id === group.id);
    return rows.length ? [blockHeading("AGREEMENTS"), notesList(rows.map(agreementNote), "")] : [];
  };
  const targetBlock = (target) => visible((row) => row.id === target.agreement_id).map((row) => ({ type: "notes", heading: "Protective agreement", notes: [agreementNote(row)] }));
  const inForce = () => toOptions(visible((row) => row.status === IN_FORCE), agreementTitle);

  return {
    connect() {
      const intel = peer("watchtower")?.intel;
      intel?.extend("group", { load: refresh, blocks: groupBlock });
      intel?.extend("target", { blocks: targetBlock, agreements: inForce });
    },
    load: () => Promise.all([refresh(), can("classifications.manage") && classifications.load()]),
    count: refresh,
    reset() {
      loadId += 1;
      data = EMPTY;
      agreements.reset();
      letters.reset();
      documents.reset();
      badges.reset();
      classifications.reset();
      switcher.reset();
    },
    pending: switcher.pending,
    show: (id) => switcher.show(navEl, id),
    hide: () => { letters.hide(); documents.hide(); navEl.replaceChildren(); }
  };
}
