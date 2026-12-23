import { createSectionSwitcher } from "../../ui/navigation.js";
import { classify, compose, element } from "../../ui/dom.js";
import { createChecklist } from "../../ui/checklist.js";
import { writer } from "../../db.js";
import { personOptions } from "../../rules/format.js";
import { CHARTER, MESSAGE, NOTICE, createVisitLog, prepareProgram } from "../../rules/warren.js";
import { createCharter } from "./charter.js";
import { createDiscussion } from "./messages.js";
import { createForms } from "./forms.js";
import { createOverview } from "./overview.js";
import { createPersonnelSection } from "./personnel.js";
import { createRecordSection } from "./records.js";

const RECORD_SECTIONS = [["operation", "recorder"], ["intel", "documents"], ["contact", "groups"], ["asset", "equipment"]];

function named(tagName, name, className, props = {}) {
  const node = Object.assign(element(tagName, className), props);
  node.dataset.part = name;
  return node;
}

function sectionEl(id, ...children) {
  const title = Object.assign(element("h2", "node-title"), { id: `warren-${id}-title` });
  const intro = id !== CHARTER && element("p", "intro");
  title.dataset.text = `warren.nav.${id}`;
  if (intro) intro.dataset.text = `warren.${id}`;
  const node = compose("section", "", compose("div", "section-head", compose("div", "section-head-title", title), intro, ...children.splice(0, 1)), ...children);
  node.dataset.section = id;
  node.hidden = true;
  node.setAttribute("aria-labelledby", title.id);
  return node;
}

const statusRow = () => compose("div", "stat-row", named("p", "status", "status-line", { role: "status" }));
const addButton = (label) => named("button", "add", "button-primary", { type: "button", textContent: label });

function recordSectionEl(id) {
  const search = named("input", "search", "field-search", { type: "search", name: `warren_${id}_search`, autocomplete: "off", ariaLabel: "Search records" });
  const view = named("select", "view", "field-compact", { name: `warren_${id}_view`, autocomplete: "off" });
  const list = compose("div", "rail", named("div", "list", "journal-list"));
  Object.assign(list.dataset, { rail: "warren-list", label: "record list" });
  return sectionEl(id, named("dl", "stats", "stat-strip", { ariaLive: "polite" }),
    compose("div", "filter-bar", search, compose("label", "", "Show ", view), addButton("Add record")),
    statusRow(),
    compose("div", "journal", list, named("article", "detail", "panel stack record", { hidden: true })));
}

export function createWarren({ rootEl, navEl, dialog, files, personnel, recordOf, rpc, getAccess, can, text, images, history, open, openTarget, openGroup, openCase }) {
  const sections = {
    overview: sectionEl("overview", null, statusRow(), named("div", "body", "stack program-page")),
    ...Object.fromEntries(RECORD_SECTIONS.map(([id]) => [id, recordSectionEl(id)])),
    [CHARTER]: sectionEl(CHARTER, null, named("div", "manual")),
    personnel: sectionEl("personnel", null, compose("div", "stat-row", named("p", "status", "status-line", { role: "status" }), addButton("Add agent")), named("div", "body", "stack program-page"))
  };
  rootEl.append(...Object.values(sections));
  const kicker = rootEl.dataset.title;
  const visits = createVisitLog(getAccess);
  let data = prepareProgram();
  let loadId = 0;
  const program = () => data;
  const write = writer(rpc, load);

  const assignments = createChecklist({
    dialog, kicker, noun: "assignment", label: "Assignment", maxLength: 300, people: () => personOptions(data.people),
    save: ({ id = null, text: body, assignee, due, done, remove }, record) => write("warren_task", { p_id: id, ...(remove ? { p_remove: true } : done !== undefined ? { p_done: done } : { p_record: record?.id ?? null, p_text: body, p_assignee: assignee, p_due: due }) })
  });

  function reveal(id, { kind = data.byId.get(id)?.kind, from = files.bookmark() } = {}) {
    if (!records[kind]) return;
    files.close();
    dialog.close();
    records[kind].reveal(id, from);
    open("warren", kind);
    scrollTo({ top: 0, behavior: "instant" });
    records[kind].focus();
  }

  const OPENERS = {
    record: (link, from) => reveal(link.ref, { from }),
    target: (link) => openTarget(link.ref),
    group: (link) => openGroup(link.ref),
    case: (link) => openCase(link.ref),
    evidence: () => open("depot", "evidence"),
    breach: () => open("wellhouse", "blackwall")
  };

  function noteOf(entry) {
    const spoken = [MESSAGE, NOTICE].includes(entry.kind);
    const note = {
      ...entry,
      ...(spoken && { title: [entry.kind === NOTICE && entry.label, entry.author].filter(Boolean).join(" · "), author: "" }),
      visual: entry.image && images.frame(images.byId(entry.image), { label: "entry image" })
    };
    return can("warren.write") && (entry.own || entry.certainty || can("warren.manage")) ? { ...note, onOpen: () => forms.openChange(entry, note), openLabel: `Open ${entry.label}` } : note;
  }

  function markOf() {
    const marking = text("warren.marking");
    return marking && { marking, audience: text("warren.audience"), tone: "warning" };
  }

  const discussion = createDiscussion({ can, write, noteOf });
  const forms = createForms({ dialog, kicker, rpc, can, text, images, program, write, reveal });
  const shared = { dialog, kicker, rpc, can, text, history, getAccess, program, write, forms, discussion, noteOf, assignments, reveal, visits };
  const charter = createCharter({ rootEl: sections[CHARTER], rpc, getAccess, program, forms, open, markOf });
  const records = { [CHARTER]: charter, ...Object.fromEntries(RECORD_SECTIONS.map(([kind]) => [kind, createRecordSection({ ...shared, rootEl: sections[kind], kind, openLink: async (link, from) => OPENERS[link.kind](link, from) })])) };
  const overview = createOverview({ ...shared, rootEl: sections.overview });
  const roster = createPersonnelSection({ ...shared, rootEl: sections.personnel, files, images, personnel, recordOf, markOf });
  const pages = { overview, ...records, personnel: roster };

  const waiting = () => data.tasks.filter((task) => task.assignee === getAccess().userId).length + (can("warren.manage") ? data.records.filter((record) => record.attention).length : 0);
  const switcher = createSectionSwitcher({
    sections,
    items: [["overview", "warren"], ...RECORD_SECTIONS, [CHARTER, "codex"], ["personnel", "personnel"]].map(([id, icon]) => ({ id, icon, capability: "node.warren", get label() { return text(`warren.nav.${id}`); } })),
    can,
    clearance: () => null,
    getCount: (id) => id === "overview" && data.kinds.size ? waiting() : undefined,
    allowPlacement: false,
    onShow: (id) => {
      charter.hide();
      if (!id) return;
      classify(sections[id], markOf());
      pages[id].render();
    }
  });

  async function load() {
    const id = ++loadId;
    const [rows] = await Promise.all([rpc("warren"), images.load().catch(console.error)]);
    if (id !== loadId) return;
    data = prepareProgram(rows);
    visits.begin();
    if (switcher.active && !rootEl.hidden) switcher.show(navEl);
  }

  return {
    load,
    reset() {
      loadId += 1;
      data = prepareProgram();
      visits.reset();
      discussion.reset();
      assignments.reset();
      for (const page of Object.values(pages)) page.reset();
      switcher.reset();
    },
    pending: switcher.pending,
    hide: charter.hide,
    show: (id) => switcher.show(navEl, id)
  };
}
