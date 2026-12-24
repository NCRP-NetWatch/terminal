import { actionBar, blockHeading, card, codedPick, compose, element, itemVisual, listOr, part, sheetHead, tagsOr, writeTo } from "../../ui/dom.js";
import { createPicker, keepRecord } from "../../ui/navigation.js";
import { historyBlock } from "../../ui/dialog.js";
import { markTag } from "../../ui/classification.js";
import { documentSheet, prose } from "../../ui/markdown.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { formatCount, noneShown, plural } from "../../rules/format.js";
import { entryField, noteField } from "../../rules/watchtower.js";
import { DOCUMENT, NOTICE } from "../../rules/warren.js";

const LINKED = ["group", "target", "case", "evidence", "breach"];
const LINK_LABELS = { group: "Organization", target: "Target file", case: "Case", evidence: "Evidence", breach: "Blackwall breach" };

export function insignia(images, program) {
  const picture = images.portraitOf("program", program.id);
  const node = picture || !program.insignia ? images.visual(picture, "warren", true) : itemVisual({ image: `data:image/svg+xml,${encodeURIComponent(program.insignia)}` });
  node.classList.add("program-mark");
  return node;
}

export function createProgramSection({ rootEl, dialog, kicker, can, text, images, history, program, write, forms, discussion, assignments, reveal, reload, openLink, openProgram }) {
  const addEl = part(rootEl, "add");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const say = writeTo(part(rootEl, "status"));
  const picker = createPicker({ keyOf: (row) => row.id, nameOf: (row) => row.name, onPick: open });
  let shown;

  const membersOf = (row) => program().people.filter((person) => person.programs.some(({ id }) => id === row.id));
  const leadOf = (row) => program().people.find((person) => person.programs.some(({ id, lead }) => id === row.id && lead));
  const objectivesOf = (row) => program().codes.list("objective").filter((goal) => goal.program === row.id);
  const leadLabel = () => program().codes.of("role", "LEAD").label;

  function openForm(row) {
    const control = can("warren.control");
    dialog.formIn(kicker)(row?.name ?? "New program", {
      heading: row ? "Edit program" : "Establish program",
      submitLabel: row ? "Save program" : "Establish program",
      note: !row && text("warren.program.form"),
      fields: [
        ...(control ? [
          { name: "name", label: "Name", maxLength: 40, required: true, value: row?.name ?? "" },
          { name: "designation", label: "Designation", maxLength: 160, required: true, wide: true, value: row?.designation ?? "" },
          entryField("Mandate", { name: "mandate", required: true, maxLength: 4000, value: row?.mandate ?? "" })
        ] : []),
        entryField("Current priorities", { name: "priorities", maxLength: 4000, value: row?.priorities ?? "" }),
        { name: "objectives", label: "Objectives, one per line", type: "textarea", rows: 4, wide: true, value: row ? objectivesOf(row).map(({ label }) => label).join("\n") : "" },
        ...(control ? [{ name: "authorities", label: "Special authorities", type: "checkboxes", options: program().codes.list("authority"), value: row?.authorities ?? [] }] : []),
        ...(row ? [] : [images.field("Insignia", { profile: "portrait" })])
      ],
      run: async ({ image, objectives, ...values }) => {
        const next = { ...row, ...values };
        let saved;
        const notice = await write("warren_program_save", { p_id: row?.id ?? null, p_name: next.name, p_designation: next.designation, p_mandate: next.mandate, p_priorities: next.priorities, p_objectives: objectives.split("\n"), p_authorities: next.authorities, p_seen: row?.updated_at ?? null }, (id) => { saved = id; });
        const lost = image && await setInsignia(saved, image).then(() => "", (error) => `The program was saved, but the insignia was not. ${error.message}`);
        if (!row) openProgram(saved);
        return notice || lost;
      }
    });
  }

  async function setInsignia(id, file) {
    await images.upload({ kind: "program", id, purpose: "portrait", file });
    await reload();
  }

  const openInsignia = (row) => dialog.formIn(kicker)(row.name, {
    heading: "Change insignia",
    submitLabel: "Save insignia",
    note: text("warren.program.insignia"),
    fields: [images.field("Insignia", { profile: "portrait", required: true })],
    run: ({ image }) => setInsignia(row.id, image)
  });

  const openRetire = (row) => dialog.formIn(kicker)(row.name, {
    heading: row.retired_at ? "Reinstate program" : "Retire program",
    submitLabel: row.retired_at ? "Reinstate program" : "Retire program",
    note: text(row.retired_at ? "warren.program.reinstate" : "warren.program.retire"),
    fields: [noteField("Reason", { required: true })],
    run: ({ text: reason }) => write("warren_program_retire", { p_id: row.id, p_reason: reason, p_reinstate: Boolean(row.retired_at) })
  });

  function recordPick(record) {
    const node = codedPick({ title: record.title, detail: [record.typeOf.label, record.statusOf.label, record.lead_name].filter(Boolean).join(" · "), code: record.code, tone: record.attention ? "warning" : record.statusOf.tone });
    node.addEventListener("click", () => reveal(record.id));
    return node;
  }

  const linkCard = (link) => link.label
    ? card({ label: LINK_LABELS[link.kind], title: link.label, description: [link.detail, link.note].filter(Boolean).join(" · "), action: "Open", onClick: () => void openLink(link).catch((error) => say(error.message)) })
    : element("p", "form-note", `${LINK_LABELS[link.kind]} linked. You do not have access to open it.`);

  function facts(row) {
    const lead = leadOf(row);
    const members = membersOf(row);
    return [
      { term: leadLabel(), description: lead?.agent_name ?? "Vacant", tone: lead ? undefined : "warning" },
      { term: "Members", description: members.filter((person) => person !== lead).map((person) => person.agent_name).join(", ") || "None" },
      ...program().people.filter((person) => person.office).map((person) => ({ term: person.office, description: person.agent_name })),
      { term: "Special authorities", description: tagsOr(row.authorities.map((code) => ({ label: program().codes.of("authority", code).label, tone: "case" }))) },
      { term: "Established", description: getWorldDateLabel(row.created_at) },
      { term: "Classification", description: markTag({ level: "compartmented", nodes: [`sap-${row.id}`], agents: [] }) }
    ];
  }

  function actions(row) {
    const documents = program().records.filter((record) => record.kind === DOCUMENT && record.program === row.id && !record.closed);
    const picture = images.portraitOf("program", row.id);
    return [
      ...documents.map((record) => [`Open ${record.typeOf.label.toLowerCase()}`, () => reveal(record.id)]),
      ...(can("warren.control") && !row.retired_at && !documents.length ? [["Write charter", () => forms.openRecord(DOCUMENT, { program: row.id })]] : []),
      ...(row.can_manage ? [["Edit program", () => openForm(row)], ["Change insignia", () => openInsignia(row)]] : []),
      ...(picture?.can_remove ? [["Remove insignia picture", () => void images.remove(picture).then(reload).catch((error) => say(error.message))]] : []),
      ...(can("warren.control") ? [[row.retired_at ? "Reinstate program" : "Retire program", () => openRetire(row)]] : [])
    ];
  }

  function draw(row, log) {
    const data = program();
    const goals = objectivesOf(row);
    const working = data.records.filter((record) => record.program === row.id && !record.closed && record.kind !== DOCUMENT);
    const tasks = data.tasks.filter((task) => (task.program ?? data.byId.get(task.record)?.program) === row.id);
    const board = data.board.filter((entry) => entry.program === row.id);
    const writes = row.can_write;
    detailEl.replaceChildren(
      compose("header", "program-head", insignia(images, row), sheetHead(text("warren.marking"), row.name, element("p", "intro", row.designation), row.retired_at && element("p", "form-note", `Retired ${getWorldDateLabel(row.retired_at)}. Its records stay on file and cannot be changed.`))),
      ...actionBar(actions(row)),
      documentSheet({
        key: "warren-program",
        label: "PROGRAM",
        facts: facts(row),
        more: [
          blockHeading(`LINKS (${formatCount(row.links.length)})`, row.can_manage && ["Link", () => void forms.openLinks(row, LINKED)]),
          listOr(row.links, (rows) => compose("div", "card-grid", ...rows.map(linkCard)), "Nothing linked.")
        ],
        main: [
          blockHeading("MANDATE"),
          prose(row.mandate || "No mandate recorded.", "brief"),
          blockHeading("CURRENT PRIORITIES"),
          prose(row.priorities || "No priorities recorded.", "brief"),
          blockHeading(`OBJECTIVES (${formatCount(goals.length)})`),
          listOr(goals, (rows) => compose("ol", "prose", ...rows.map(({ label }) => element("li", "", label))), "No objectives recorded."),
          blockHeading(`OPEN RECORDS (${formatCount(working.length)})`),
          listOr(working, (rows) => compose("div", "pick-list", ...rows.map(recordPick)), "No open record."),
          blockHeading(`OPEN ASSIGNMENTS (${formatCount(tasks.length)})`),
          ...assignments.draw(tasks, { owner: { id: `program-${row.id}`, program: row.id }, title: row.name, say, canTick: writes, canEdit: writes, canAdd: writes, lead: (task) => data.byId.get(task.record)?.code, action: (task) => data.byId.has(task.record) && ["Open", () => reveal(task.record)], emptyText: "No assignment is open." })
        ],
        side: [
          blockHeading(`BOARD (${formatCount(board.length)})`),
          ...discussion.draw({ key: `program-${row.id}`, entries: board, placeholder: `Write to everyone in ${row.name}`, emptyText: "No posts recorded.", posts: writes ? [["Post", { program: row.id }], ...(row.can_manage ? [["Post as notice", { program: row.id, kind: NOTICE }]] : [])] : [] }),
          log && historyBlock("HISTORY", log.notes.toReversed())
        ]
      })
    );
  }

  async function open(row) {
    detailEl.hidden = !row;
    shown = row;
    if (!row) return detailEl.replaceChildren();
    draw(row);
    if (!row.can_review) return;
    const log = await history("warren_program", row.id).catch((error) => say(error.message));
    if (log && shown === row) draw(row, log);
  }

  function render() {
    const { programs, kinds } = program();
    const rows = [...programs.values()];
    addEl.hidden = !can("warren.control");
    const groups = [["In service", rows.filter((row) => !row.retired_at)], ["Retired", rows.filter((row) => row.retired_at)]].filter(([, group]) => group.length).map(([label, group]) => ({ label, rows: group }));
    picker.drawList(listEl, {
      groups,
      entry: (row) => codedPick({ title: row.name, detail: `${leadLabel()}: ${leadOf(row)?.agent_name ?? "Vacant"}`, code: plural(membersOf(row).length, "member"), tone: row.retired_at ? "neutral" : leadOf(row) ? undefined : "warning" }),
      emptyText: noneShown("programs", 0, kinds.size ? "You are not cleared for a program." : "Loading…")
    });
  }

  keepRecord(rootEl, picker);
  addEl.addEventListener("click", () => openForm());

  return { render, say, reset() { shown = undefined; say(""); detailEl.replaceChildren(); } };
}
