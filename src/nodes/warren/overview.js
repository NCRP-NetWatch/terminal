import { blockHeading, button, card, compose, element, listOr, part, readout, sheetHead, toned, writeTo } from "../../ui/dom.js";
import { timeline } from "../../ui/dialog.js";
import { compareText, formatCount } from "../../rules/format.js";
import { GENERAL, MESSAGE, NOTICE } from "../../rules/warren.js";
import { insignia } from "./programs.js";

const RECENT = 15;

export function createOverview({ rootEl, can, text, images, getAccess, program, may, discussion, noteOf, assignments, programForms, reveal, visits, openProgram }) {
  const addEl = part(rootEl, "add");
  const bodyEl = part(rootEl, "body");
  const say = writeTo(part(rootEl, "status"));

  function programCard(row) {
    const lead = program().people.find((person) => person.programs.some(({ id, lead: leads }) => id === row.id && leads));
    return compose("article", "panel program-head", insignia(images, row), compose("div", "stack",
      sheetHead(text("warren.marking"), row.name, element("p", "intro", row.designation)),
      compose("div", "stat-row", readout([{ term: program().codes.of("role", "LEAD").label, description: lead?.agent_name ?? "Vacant", tone: lead ? undefined : "warning" }], "readout fact-line"), button("Open program", () => openProgram(row.id)))));
  }

  function recordCard(record) {
    return toned(card({ label: `${record.code} · ${record.typeOf.label} · ${record.statusOf.label}`, title: record.title, description: record.attention ?? ([program().scoped && record.filed, record.lead_name, record.details.place, record.details.window].filter(Boolean).join(" · ") || undefined), action: "Open", onClick: () => reveal(record.id) }), record.attention ? "warning" : record.statusOf.tone);
  }

  function development(entry) {
    const record = program().byId.get(entry.record);
    const note = noteOf(entry);
    return { ...note, title: [visits.isNew(entry.addedAt, entry.by) && "New", program().scoped && record?.filed, record?.title, entry.title].filter(Boolean).join(" · "), onOpen: () => reveal(entry.record), openLabel: `Open ${record?.code}` };
  }

  function render() {
    const { kinds, programs, records, recent, tasks, board, byId, scoped } = program();
    addEl.hidden = !can("warren.control");
    if (!kinds.size) return bodyEl.replaceChildren(element("p", "form-note", "Loading…"));
    const { userId } = getAccess();
    const active = [...programs.values()].filter((row) => !row.retired_at).toSorted((a, b) => compareText(a.name, b.name));
    const scopeOf = (item) => programs.get(item.program ?? byId.get(item.record)?.program)?.name ?? GENERAL;
    const writes = active.some((row) => row.can_write) || can("warren.write");
    const waiting = records.filter((record) => record.attention);
    const operations = records.filter((record) => record.kind === "operation" && !record.closed && !record.attention);
    const mine = tasks.filter((task) => task.assignee === userId);
    const open = writes ? tasks.filter((task) => task.assignee !== userId) : tasks;
    const checklist = (rows, options) => assignments.draw(rows, { title: "Assignment", say, canTick: writes, canEdit: writes, lead: (task) => [scoped && scopeOf(task), byId.get(task.record)?.code].filter(Boolean).join(" · "), action: (task) => byId.has(task.record) && ["Open", () => reveal(task.record)], ...options });
    bodyEl.replaceChildren(
      ...(active.length ? [compose("div", "program-cards", ...active.map(programCard))] : []),
      ...(waiting.length ? [compose("section", "stack", blockHeading(`WAITING FOR LEADERSHIP (${formatCount(waiting.length)})`), compose("div", "card-grid", ...waiting.map(recordCard)))] : []),
      compose("div", "program-board",
        compose("div", "stack",
          blockHeading(`${waiting.length ? "OTHER OPEN" : "OPEN"} OPERATIONS (${formatCount(operations.length)})`),
          listOr(operations, (rows) => compose("div", "card-grid", ...rows.map(recordCard)), `No ${waiting.length ? "other " : ""}operation is open.`),
          blockHeading("RECENT DEVELOPMENTS"),
          timeline(recent.filter((entry) => entry.kind !== MESSAGE).slice(0, RECENT).map(development), "No developments recorded.")),
        compose("div", "stack",
          ...(writes ? [blockHeading(`YOUR ASSIGNMENTS (${formatCount(mine.length)})`), ...checklist(mine, { emptyText: "No assignments recorded for you." })] : []),
          ...(open.length || !writes ? [blockHeading(`${writes ? "OTHER OPEN" : "OPEN"} ASSIGNMENTS (${formatCount(open.length)})`), ...checklist(open, { emptyText: "No assignment is open." })] : []),
          blockHeading("BOARD"),
          ...discussion.draw({ key: "board", entries: board.map((entry) => ({ ...entry, filed: scopeOf(entry) })), placeholder: `Write to everyone in ${GENERAL}`, emptyText: "No posts recorded.", posts: may("write") ? [["Post", {}], ...(may("manage") ? [["Post as notice", { kind: NOTICE }]] : [])] : [] })))
    );
  }

  addEl.addEventListener("click", () => programForms.openProgramForm());

  return { render, say, reset: () => { say(""); bodyEl.replaceChildren(); } };
}
