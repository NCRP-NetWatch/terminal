import { createSectionSwitcher } from "../../ui/navigation.js";
import { blockHeading, sectionsOf } from "../../ui/dom.js";
import { notesList } from "../../ui/dialog.js";
import { writer } from "../../db.js";
import { createCodeBook } from "../../rules/watchtower.js";
import { toOptions } from "../../rules/format.js";
import { agreementCode, agreementTitle, reviewDue } from "../../rules/collator.js";
import { createAgreements } from "./agreements.js";
import { createBadgeSection } from "./badge-section.js";
import { createClassifications } from "./classifications.js";
import { createDocumentsSection } from "../academy/documents.js";

const SECTIONS = [
  { id: "agreements", icon: "documents", label: "AGREEMENTS", capability: "collator.view" },
  { id: "correspondence", icon: "requests", label: "CORRESPONDENCE", capability: "documents.view" },
  { id: "classifications", icon: "maintenance", label: "CLASSIFICATIONS", capability: "classifications.manage" },
  { id: "badges", icon: "badges", label: "BADGE CUSTOMIZER", capability: "badges.view" }
];
const EMPTY = { codes: createCodeBook(), agreements: [], groups: [], agents: [], notice: "Loading agreements…" };

export function createCollator({ rootEl, navEl, dialog, getSupabaseClient, rpc, getAccess, can, clearance, text, peer, open, lists }) {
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
    rootEl: sections.correspondence, dialog, getSupabaseClient, rpc, getAccess, letters: true, place: "COLLATOR",
    canManage: () => can("collator.manage"),
    agreements: () => toOptions(data.agreements, agreementTitle),
    onLoad: (_, first) => first || data.notice || refresh().catch(console.error)
  });
  const openLetter = (id) => { dialog.close(); show("correspondence"); letters.open(id); };
  const composeLetter = (agreement) => { dialog.close(); show("correspondence"); letters.compose({ agreement_id: agreement }); };
  const openGroup = (group) => peer("watchtower").intel.openGroup(group);
  const agreements = createAgreements({ rootEl: sections.agreements, dialog, can, clearance, text, write, getData: () => data, openLetter, composeLetter, openGroup });
  const badges = createBadgeSection({ rootEl: sections.badges, canExport: () => can("badges.export"), text, getAccess });
  const classifications = createClassifications({ rootEl: sections.classifications, rpc, lists });
  const switcher = createSectionSwitcher({
    sections,
    items: SECTIONS,
    can, clearance,
    getCount: (id) => id === "agreements" ? data.agreements.filter((row) => reviewDue(row)).length : 0,
    onShow: (id) => {
      letters.hide();
      ({ agreements: agreements.render, badges: badges.show, correspondence: letters.show, classifications: classifications.render })[id]?.();
    }
  });

  const groupBlock = (group) => {
    if (!can("collator.view")) return [];
    const rows = data.agreements.filter((row) => row.group_id === group.id);
    return rows.length ? [blockHeading("AGREEMENTS"), notesList(rows.map((row) => ({ title: agreementTitle(row), text: row.purpose ?? "", meta: data.codes.label("agreement_status", row.status), onOpen: () => { show("agreements"); agreements.reveal(row.id); }, openLabel: `Open ${agreementCode(row.id)}` })), "")] : [];
  };

  return {
    connect: () => peer("watchtower")?.intel.extend("group", { load: refresh, blocks: groupBlock }),
    load: () => Promise.all([refresh(), can("documents.view") && letters.load(), can("classifications.manage") && classifications.load()]),
    count: refresh,
    reset() {
      loadId += 1;
      data = EMPTY;
      agreements.reset();
      letters.reset();
      badges.reset();
      classifications.reset();
      switcher.reset();
    },
    pending: switcher.pending,
    show: (id) => switcher.show(navEl, id),
    hide: () => { letters.hide(); navEl.replaceChildren(); }
  };
}
