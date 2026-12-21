import { createSectionSwitcher } from "../../ui/navigation.js";
import { sectionsOf } from "../../ui/dom.js";
import { createCorrespondence } from "../collator/documents.js";
import { createNcpd } from "./ncpd.js";

const SECTIONS = [
  { id: "relationships", icon: "callbox", label: "RELATIONSHIPS", capability: "affairs.view" },
  { id: "agreements", icon: "documents", label: "AGREEMENTS", capability: "affairs.view" },
  { id: "correspondence", icon: "requests", label: "CORRESPONDENCE", capability: "affairs.view" },
  { id: "ncpd", icon: "callbox", label: "NCPD", capability: ["callbox.view", "callbox.manage"], group: true }
];

export function createCallbox({ documents, affairs, rootEl, navEl, ...context }) {
  const { dialog, rpc, getAccess, can, clearance } = context;
  const main = sectionsOf(rootEl);
  const ncpd = createNcpd({ ...context, rootEl: main.ncpd });
  let returnPage;
  const letters = createCorrespondence({
    rootEl: main.correspondence, dialog, feed: documents, rpc, getAccess, place: "CALLBOX", can, affairs,
    afterSave: affairs.load,
    back: (id) => {
      if (returnPage === "relationships") switcher.show(navEl, "relationships");
      else revealAgreement(id);
    },
    backLabel: () => returnPage === "relationships" ? "Return to relationship" : "Return to agreement"
  });
  const switcher = createSectionSwitcher({
    sections: main, items: SECTIONS, can, clearance,
    getCount: (id) => id === "ncpd" ? ncpd.awaiting() : id === "agreements" ? affairs.pending() : 0,
    onShow(id, page) {
      if (id !== "correspondence") letters.hide();
      if (id === "ncpd") ncpd.show(page);
      if (id === "relationships") affairs.showRelationships();
      if (id === "correspondence") letters.show();
      if (id === "agreements") affairs.render();
    }
  });

  function revealAgreement(id) {
    switcher.show(navEl, "agreements");
    affairs.reveal(id);
  }

  function correspondence() {
    returnPage = switcher.active;
    switcher.show(navEl, "correspondence");
  }

  return {
    revealAgreement,
    openLetter(id) { correspondence(); letters.open(id); },
    composeLetter(id) { correspondence(); letters.compose({ agreement_id: id }); },
    load: () => Promise.all([affairs.load(), ncpd.load()]),
    reset() {
      returnPage = undefined;
      letters.reset();
      affairs.reset();
      ncpd.reset();
      switcher.reset();
    },
    pending: (counts) => [...switcher.pending(counts).filter(({ id }) => id !== "ncpd"), ...ncpd.pending(counts)],
    show(id) {
      if (ncpd.includes(id)) switcher.show(navEl, "ncpd", id);
      else switcher.show(navEl, id);
    },
    hide: () => { letters.hide(); navEl.replaceChildren(); }
  };
}
