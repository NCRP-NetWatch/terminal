import { createSectionSwitcher } from "../../ui/navigation.js";
import { sectionsOf } from "../../ui/dom.js";
import { createNcpd } from "./ncpd.js";

const SECTIONS = [
  { id: "relationships", icon: "callbox", label: "RELATIONSHIPS", capability: "affairs.view" },
  { id: "agreements", icon: "documents", label: "AGREEMENTS", capability: "affairs.view" },
  { id: "correspondence", icon: "requests", label: "CORRESPONDENCE", capability: "affairs.view" },
  { id: "ncpd", icon: "callbox", label: "NCPD", capability: ["callbox.view", "callbox.manage"], group: true }
];

export function createCallbox({ letters, affairs, pendingIn, rootEl, navEl, ...context }) {
  const { can, clearance } = context;
  const main = sectionsOf(rootEl);
  const ncpd = createNcpd({ ...context, rootEl: main.ncpd });
  let returnPage;
  const switcher = createSectionSwitcher({
    sections: main, items: SECTIONS, can, clearance,
    pendingIn: () => ({ ...pendingIn("callbox"), ncpd: pendingIn("callbox")?.memoranda }),
    getCount: (id) => id === "ncpd" ? ncpd.awaiting() : id === "agreements" ? affairs.pending() : undefined,
    onShow(id, page) {
      if (id !== "correspondence") letters.hide();
      if (id === "ncpd") ncpd.show(page);
      if (id === "relationships") affairs.showRelationships();
      if (id === "correspondence") letters.show(main.correspondence);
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
    returnPage: () => returnPage === "relationships" ? "relationships" : "agreements",
    openLetter(id) { correspondence(); letters.open(id); },
    composeLetter(id) { correspondence(); letters.compose({ agreement_id: id }); },
    get section() { return switcher.active === "ncpd" ? "ncpd" : "affairs"; },
    loadNcpd: ncpd.load,
    reset() {
      returnPage = undefined;
      affairs.reset();
      ncpd.reset();
      switcher.reset();
    },
    pending: (counts) => [...switcher.pending(counts).filter(({ id }) => id !== "ncpd"), ...ncpd.pending(counts)],
    show(id) {
      if (ncpd.includes(id)) switcher.show(navEl, "ncpd", id);
      else switcher.show(navEl, id);
    },
    hide: () => { returnPage = undefined; letters.hide(); navEl.replaceChildren(); }
  };
}
