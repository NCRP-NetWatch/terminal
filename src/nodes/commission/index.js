import { createSectionSwitcher } from "../../ui/navigation.js";
import { sectionsOf } from "../../ui/dom.js";
import { createDocket } from "./docket.js";
import { createInternal } from "./internal.js";
import { createNcpd } from "./ncpd.js";

const MATTERS = ["affairs.internal", "affairs.officer"];
const SECTIONS = [
  { id: "docket", icon: "requests", label: "DOCKET", capability: ["affairs.view", ...MATTERS] },
  { id: "internal", icon: "command", label: "INTERNAL AFFAIRS", capability: MATTERS },
  { id: "external", icon: "commission", label: "EXTERNAL AFFAIRS", capability: "affairs.view" },
  { id: "correspondence", icon: "documents", label: "CORRESPONDENCE", capability: "affairs.view" },
  { id: "ncpd", icon: "badges", label: "NCPD", capability: ["ncpd.view", "ncpd.manage"], group: true }
];
const LOADS = { docket: "docket", internal: "internal", ncpd: "ncpd" };
const LOADING = "Loading the docket…";

export function createCommission({ letters, affairs, register, pendingIn, open, openEntry, rootEl, navEl, ...context }) {
  const { can, sees, clearance, getAccess } = context;
  const main = sectionsOf(rootEl);
  const ncpd = createNcpd({ ...context, rootEl: main.ncpd });
  const internal = createInternal({ ...context, rootEl: main.internal, openRecord, openEntry, entries: (id) => sees("register.view") && id ? register.forMember(id) : [] });
  let ready = false;
  const docket = createDocket({
    rootEl: main.docket, getAccess, openRecord,
    sources: () => ({ matters: internal.rows(), agreements: affairs.rows(), memos: ncpd.awaited(), notice: ready ? "" : LOADING })
  });
  const pages = { docket, internal, external: affairs, correspondence: { render: () => letters.show(main.correspondence) } };
  const switcher = createSectionSwitcher({
    sections: main, items: SECTIONS, can: sees, clearance,
    pendingIn: () => ({ ...pendingIn("commission"), ncpd: pendingIn("commission")?.memoranda }),
    getCount: (id) => ({ ncpd: ncpd.awaiting, external: affairs.pending, internal: internal.pending })[id]?.(),
    onShow(id, page) {
      if (id !== "correspondence") letters.hide();
      if (id === "ncpd") ncpd.show(page);
      else pages[id]?.render();
    }
  });

  function openRecord(section, id) {
    if (section === "memoranda") ncpd.reveal(id);
    if (section === "internal") internal.reveal(id);
    open("commission", section);
    if (section === "external") affairs.reveal(id);
  }

  return {
    openRecord,
    openMatter(id, documentId) { internal.reveal(id, documentId); open("commission", "internal"); },
    openLetter(id) { switcher.show(navEl, "correspondence"); letters.open(id); },
    composeLetter(id) { switcher.show(navEl, "correspondence"); letters.compose({ agreement_id: id }); },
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
    pending: (counts) => [...switcher.pending(counts).filter(({ id }) => id !== "ncpd"), ...ncpd.pending(counts)],
    show(id) {
      if (ncpd.includes(id)) switcher.show(navEl, "ncpd", id);
      else switcher.show(navEl, id);
    },
    hide() { letters.hide(); navEl.replaceChildren(); }
  };
}
