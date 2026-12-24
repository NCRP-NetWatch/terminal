import { createSectionSwitcher } from "../../ui/navigation.js";
import { classify, compose, named } from "../../ui/dom.js";
import { createSection } from "../../ui/sections.js";
import { createChecklist } from "../../ui/checklist.js";
import { writer } from "../../db.js";
import { personOptions } from "../../rules/format.js";
import { DOCUMENT, MESSAGE, NOTICE, clearedFor, createVisitLog, holds, prepareProgram } from "../../rules/warren.js";
import { createDiscussion } from "./messages.js";
import { createDocuments } from "./documents.js";
import { createForms } from "./forms.js";
import { createOverview } from "./overview.js";
import { createPersonnelSection } from "./personnel.js";
import { createProgramSection } from "./programs.js";
import { createRecordSection } from "./records.js";

const RECORD_SECTIONS = [["operation", "recorder"], ["intel", "documents"], ["contact", "groups"], ["asset", "equipment"]];

const sectionEl = (id, options, ...children) => createSection({ section: id, wording: `warren.nav.${id}`, ...(id !== DOCUMENT && { intro: `warren.${id}` }), ...options }, ...children);
const programPage = () => named("div", "body", "stack program-page");
const addRow = (label) => compose("div", "stat-row", named("p", "status", "status-line", { role: "status" }), named("button", "add", "button-primary", { type: "button", textContent: label, hidden: true }));

export function createWarren({ rootEl, dialog, files, personnel, recordOf, rpc, getAccess, can, text, images, history, open, openRecord, openTarget, openGroup, openCase }) {
  const sections = {
    overview: sectionEl("overview", { status: "" }, programPage()),
    programs: sectionEl("programs", { journal: "program list" }, addRow("Establish program")),
    ...Object.fromEntries(RECORD_SECTIONS.map(([id]) => [id, sectionEl(id, { stats: "", search: "", show: "", add: "Add record", status: "", journal: "record list" })])),
    [DOCUMENT]: sectionEl(DOCUMENT, { show: "", add: "Add document" }, named("div", "manual")),
    personnel: sectionEl("personnel", {}, addRow("Add agent"), programPage())
  };
  rootEl.append(...Object.values(sections));
  const kicker = rootEl.dataset.title;
  const visits = createVisitLog(getAccess);
  let data = prepareProgram();
  let loadId = 0;
  const program = () => data;
  const write = writer(rpc, load);
  const may = (need, id) => holds(data, can, need, id);
  const programOf = (item) => item?.record ? data.byId.get(item.record)?.program : item?.program;

  const assignments = createChecklist({
    dialog, kicker, noun: "assignment", label: "Assignment", maxLength: 300, people: (task, owner) => personOptions(data.people.filter((person) => clearedFor(person, programOf(task ?? owner)))),
    save: ({ id = null, text: body, assignee, due, done, remove }, record) => write("warren_task", { p_id: id, ...(remove ? { p_remove: true } : done !== undefined ? { p_done: done } : { p_record: record?.code ? record.id : null, p_program: record?.program ?? null, p_text: body, p_assignee: assignee, p_due: due }) })
  });

  function reveal(id, kind = data.byId.get(id)?.kind) {
    if (records[kind]) openRecord(id, "warren", kind);
  }

  const OPENERS = {
    record: (link) => reveal(link.ref),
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
      ...(spoken && { title: [entry.filed, entry.kind === NOTICE && entry.label, entry.author].filter(Boolean).join(" · "), author: "" }),
      visual: entry.image && images.frame(images.byId(entry.image), { label: "entry image" })
    };
    const writes = entry.record ? data.byId.get(entry.record)?.can_write : may("write", entry.program);
    return writes && (entry.own || entry.certainty || may("manage", programOf(entry))) ? { ...note, onOpen: () => forms.openChange(entry, note), openLabel: `Open ${entry.label}` } : note;
  }

  const markOf = () => getAccess().clearance("node.warren");

  const discussion = createDiscussion({ write, noteOf });
  const forms = createForms({ dialog, kicker, rpc, can, text, images, program, may, programOf, write, reveal, openRecord, getAccess });
  const openLink = async (link) => OPENERS[link.kind](link);
  const openProgram = (id) => openRecord(id, "warren", "programs");
  const shared = { dialog, kicker, rpc, can, may, text, images, history, getAccess, program, write, forms, discussion, noteOf, assignments, reveal, visits, reload: load, openLink, openProgram };
  const documents = createDocuments({ rootEl: sections[DOCUMENT], rpc, can, getAccess, program, forms, open, markOf });
  const records = { [DOCUMENT]: documents, ...Object.fromEntries(RECORD_SECTIONS.map(([kind]) => [kind, createRecordSection({ ...shared, rootEl: sections[kind], kind, openCase })])) };
  const overview = createOverview({ ...shared, rootEl: sections.overview });
  const roster = createPersonnelSection({ ...shared, rootEl: sections.personnel, files, personnel, recordOf, markOf });
  const programs = createProgramSection({ ...shared, rootEl: sections.programs });
  const pages = { overview, programs, ...records, personnel: roster };

  const waiting = () => data.tasks.filter((task) => task.assignee === getAccess().userId).length + data.records.filter((record) => record.attention && record.can_answer).length;
  const switcher = createSectionSwitcher({
    sections,
    items: [["overview", "warren"], ["programs", "badges"], ...RECORD_SECTIONS, [DOCUMENT, "codex"], ["personnel", "personnel"]].map(([id, icon]) => ({ id, icon, lead: id === "overview", capability: "node.warren", get label() { return text(`warren.nav.${id}`); } })),
    can,
    clearance: () => null,
    getCount: (id) => id === "overview" && data.kinds.size ? waiting() : undefined,
    takesPlaced: false,
    onShow: (id) => {
      documents.hide();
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
    if (switcher.active && !rootEl.hidden) switcher.show();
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
    nav: switcher,
    hide: documents.hide,
    popup: documents.popup
  };
}
