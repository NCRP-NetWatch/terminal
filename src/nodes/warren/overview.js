import { blockHeading, card, compose, element, listOr, part, readout, sheetHead, toned, writeTo } from "../../ui/dom.js";
import { timeline } from "../../ui/dialog.js";
import { formatCount } from "../../rules/format.js";
import { MESSAGE } from "../../rules/warren.js";

const RECENT = 15;

function insignia(source) {
  const image = Object.assign(element("img", "program-mark"), { alt: "", decoding: "async" });
  if (source) image.src = `data:image/svg+xml,${encodeURIComponent(source)}`;
  return image;
}

export function createOverview({ rootEl, can, text, getAccess, program, discussion, noteOf, assignments, forms, reveal, visits }) {
  const bodyEl = part(rootEl, "body");
  const say = writeTo(part(rootEl, "status"));

  function masthead() {
    const { people } = program();
    const command = people.filter((person) => person.office);
    const lead = people.find((person) => person.lead);
    return compose("header", "panel program-head", insignia(text("warren.insignia")), compose("div", "stack",
      sheetHead(text("warren.marking"), text("warren.program"), element("p", "intro", text("warren.designation"))),
      readout([
        { term: program().codes.of("role", "LEAD").label, description: lead?.agent_name ?? "Vacant", tone: lead ? undefined : "warning" },
        ...command.map((person) => ({ term: person.office, description: person.agent_name }))
      ], "readout fact-line")));
  }

  function recordCard(record) {
    return toned(card({ label: `${record.code} · ${record.typeOf.label} · ${record.statusOf.label}`, title: record.title, description: record.attention ?? ([record.lead_name, record.details.place, record.details.window].filter(Boolean).join(" · ") || undefined), action: "Open", onClick: () => reveal(record.id) }), record.attention ? "warning" : record.statusOf.tone);
  }

  function development(entry) {
    const record = program().byId.get(entry.record);
    const note = noteOf(entry);
    return { ...note, title: [visits.isNew(entry.addedAt, entry.by) && "New", record?.title, entry.title].filter(Boolean).join(" · "), onOpen: () => reveal(entry.record), openLabel: `Open ${record?.code}` };
  }

  function render() {
    const { kinds, records, recent, tasks, board, byId } = program();
    if (!kinds.size) return bodyEl.replaceChildren(element("p", "form-note", "Loading…"));
    const { userId } = getAccess();
    const writes = can("warren.write");
    const waiting = records.filter((record) => record.attention);
    const operations = records.filter((record) => record.kind === "operation" && !record.closed && !record.attention);
    const mine = tasks.filter((task) => task.assignee === userId);
    const open = writes ? tasks.filter((task) => task.assignee !== userId) : tasks;
    const checklist = (rows, options) => assignments.draw(rows, { title: "Program assignment", say, canTick: writes, canEdit: writes, lead: (task) => byId.get(task.record)?.code, action: (task) => byId.has(task.record) && ["Open", () => reveal(task.record)], ...options });
    bodyEl.replaceChildren(
      masthead(),
      ...(waiting.length ? [compose("section", "stack", blockHeading(`WAITING FOR LEADERSHIP (${formatCount(waiting.length)})`), compose("div", "card-grid", ...waiting.map(recordCard)))] : []),
      compose("div", "program-board",
        compose("div", "stack",
          blockHeading(`${waiting.length ? "OTHER OPEN" : "OPEN"} OPERATIONS (${formatCount(operations.length)})`, writes && ["Add operation", () => forms.openRecord("operation")]),
          listOr(operations, (rows) => compose("div", "card-grid", ...rows.map(recordCard)), `No ${waiting.length ? "other " : ""}operation is open.`),
          blockHeading("RECENT DEVELOPMENTS"),
          timeline(recent.filter((entry) => entry.kind !== MESSAGE).slice(0, RECENT).map(development), "No developments recorded.")),
        compose("div", "stack",
          ...(writes ? [blockHeading(`YOUR ASSIGNMENTS (${formatCount(mine.length)})`), ...checklist(mine, { canAdd: true, emptyText: "No assignments recorded for you." })] : []),
          ...(open.length || !writes ? [blockHeading(`${writes ? "OTHER OPEN" : "OPEN"} ASSIGNMENTS (${formatCount(open.length)})`), ...checklist(open, { emptyText: "No assignment is open." })] : []),
          blockHeading("BOARD"),
          ...discussion.draw({ entries: board, placeholder: "Write to everyone in the program", emptyText: "No posts recorded.", canPost: writes, canNotify: can("warren.manage") })))
    );
  }

  return { render, say, reset: () => { say(""); bodyEl.replaceChildren(); } };
}
