import { createSectionSwitcher } from "../../ui/navigation.js";
import { classify, compose, named } from "../../ui/dom.js";
import { createSection } from "../../ui/sections.js";
import { createChecklist } from "../../ui/checklist.js";
import { writer } from "../../db.js";
import { personOptions } from "../../rules/format.js";
import { DOCUMENT, MESSAGE, NOTICE, clearedFor, createVisitLog, holds, prepareProgram } from "../../rules/warren.js";
import { createDiscussion } from "./messages.js";
import { createDirective, createDocuments } from "./documents.js";
import { createForms } from "./forms.js";
import { createOverview } from "./overview.js";
import { createPersonnelSection } from "./personnel.js";
import { createProgramFile, createProgramForms, indexMark } from "./programs.js";
import { createRecordSection } from "./records.js";

const RECORD_SECTIONS = [["operation", "recorder"], ["intel", "documents"], ["contact", "groups"], ["asset", "equipment"]];
const SPACE = /^program-(\d+)$/;

const keyOf = (scope) => `program-${scope}`;
const sectionEl = (id, options, ...children) => createSection({ section: id, wording: `warren.nav.${id}`, ...options }, ...children);
const programPage = () => named("div", "body", "stack program-page");
const addRow = (label) => compose("div", "stat-row", named("p", "status", "status-line", { role: "status" }), named("button", "add", "button-primary", { type: "button", textContent: label, hidden: true }));

export function createWarren({ rootEl, dialog, files, personnel, recordOf, rpc, pendingIn, getAccess, can, text, images, history, open, openRecord, openTarget, openGroup, openCase }) {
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
    const record = data.byId.get(id);
    const scope = record?.program ?? record?.shared[0];
    if (kind) openRecord(id, "warren", ...(scope ? [keyOf(scope)] : []), kind);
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

  const markOf = (scope) => scope ? getAccess().marks.of({ level: "compartmented", nodes: [`sap-${scope}`], agents: [] }) : getAccess().clearance("node.warren");

  const discussion = createDiscussion({ write, noteOf });
  const forms = createForms({ dialog, kicker, rpc, can, text, images, program, may, programOf, write, reveal, openRecord, getAccess });
  const openLink = async (link) => OPENERS[link.kind](link);
  const openProgram = (id) => open("warren", keyOf(id), "overview");
  const programForms = createProgramForms({ dialog, kicker, can, text, images, program, write, reload: load, openProgram });
  const shared = { dialog, kicker, rpc, can, may, text, images, history, getAccess, program, write, forms, programForms, discussion, noteOf, assignments, reveal, visits, reload: load, openLink, openProgram, openRecord, open, files, personnel, recordOf, markOf };
  const directive = createDirective(shared);
  const spaces = {};

  function createSpace(rootEl, scope, options) {
    const records = RECORD_SECTIONS.filter(([kind]) => scope || kind !== "operation");
    const sections = {
      overview: scope ? sectionEl("overview", { status: "" }, named("article", "body", "panel stack record program-file")) : sectionEl("overview", { intro: "warren.overview" }, addRow("Establish program"), programPage()),
      ...Object.fromEntries(records.map(([id]) => [id, sectionEl(id, { intro: `warren.${id}`, stats: "", search: "", show: "", add: "Add record", status: "", journal: "record list" })])),
      [DOCUMENT]: sectionEl(DOCUMENT, { show: "", add: "Add document" }, named("div", "manual")),
      personnel: sectionEl("personnel", { intro: scope ? "warren.members" : "warren.personnel" }, addRow("Add agent"), programPage())
    };
    rootEl.append(...Object.values(sections));
    const documents = createDocuments({ ...shared, rootEl: sections[DOCUMENT], scope });
    const pages = {
      overview: (scope ? createProgramFile : createOverview)({ ...shared, rootEl: sections.overview, scope }),
      ...Object.fromEntries(records.map(([kind]) => [kind, createRecordSection({ ...shared, rootEl: sections[kind], kind, scope })])),
      [DOCUMENT]: documents,
      personnel: createPersonnelSection({ ...shared, rootEl: sections.personnel, scope })
    };
    const items = [["overview", "warren"], ...records, [DOCUMENT, "codex"], ["personnel", "personnel"]].map(([id, icon]) => ({ id, icon, lead: id === "overview", capability: "node.warren", get label() { return text(`warren.nav.${id}`); } }));
    const nav = createSectionSwitcher({
      ...options, sections, items, can,
      clearance: () => null,
      takesPlaced: false,
      onShow: (id) => {
        documents.hide();
        if (!pages[id]) return;
        classify(sections[id], markOf(scope));
        pages[id].render();
      }
    });
    return {
      nav, sections, items,
      hide: documents.hide,
      reset() {
        for (const page of Object.values(pages)) page.reset();
        nav.reset();
      }
    };
  }

  const general = createSpace(rootEl, null, { inners: spaces, pendingIn: () => pendingIn("warren"), onMissing: (key) => { if (!data.kinds.size && SPACE.test(key)) addSpace(Number(SPACE.exec(key)[1])); } });

  function addSpace(scope) {
    const key = keyOf(scope);
    const el = compose("div", "");
    const row = () => data.programs.get(scope);
    spaces[key] = createSpace(el, scope);
    for (const wordEl of el.querySelectorAll("[data-text]")) wordEl.textContent = text(wordEl.dataset.text);
    el.hidden = true;
    general.sections[key] = el;
    general.items.push({ id: key, icon: "badges", capability: "node.warren", restricted: true, inner: true, get label() { return row()?.name ?? ""; }, get visual() { return row() && indexMark(images, row()); }, get code() { return row()?.retired_at ? "RETIRED" : text("warren.marking"); } });
    rootEl.append(el);
  }

  function removeSpace(key) {
    spaces[key].reset();
    general.sections[key].remove();
    general.items.splice(general.items.findIndex(({ id }) => id === key), 1);
    delete general.sections[key];
    delete spaces[key];
  }

  function syncSpaces() {
    const keys = [...data.programs.keys()].map(keyOf);
    for (const key of Object.keys(spaces)) if (!keys.includes(key)) removeSpace(key);
    for (const id of data.programs.keys()) if (!spaces[keyOf(id)]) addSpace(id);
  }

  async function load() {
    const id = ++loadId;
    const [rows] = await Promise.all([rpc("warren"), images.load().catch(console.error)]);
    if (id !== loadId) return;
    data = prepareProgram(rows);
    getAccess().marks.learn(data.groups);
    visits.begin();
    syncSpaces();
    if (general.nav.active && !rootEl.hidden) general.nav.show();
  }

  return {
    load,
    reset() {
      loadId += 1;
      data = prepareProgram();
      visits.reset();
      discussion.reset();
      assignments.reset();
      directive.reset();
      for (const key of Object.keys(spaces)) removeSpace(key);
      general.reset();
    },
    nav: general.nav,
    hide: () => [general, ...Object.values(spaces)].forEach((space) => space.hide()),
    popup: directive.popup
  };
}
