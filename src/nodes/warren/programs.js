import { actionBar, blockHeading, card, codedPick, compose, element, itemVisual, listOr, marking, part, sheetHead, tagsOr, writeTo } from "../../ui/dom.js";
import { historyBlock } from "../../ui/dialog.js";
import { documentSheet, prose } from "../../ui/markdown.js";
import { agentNode, factsOf } from "../../ui/projected.js";
import { createProjection, projectionSwitch } from "../../ui/projection.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { formatCount } from "../../rules/format.js";
import { entryField, noteField } from "../../rules/watchtower.js";
import { DOCUMENT, NOTICE, mayFile } from "../../rules/warren.js";

const RECORD_GLYPHS = { operation: "mission", contact: "runner", asset: "item", [DOCUMENT]: "paper" };
const LINK_GLYPHS = { group: "organization", target: "runner", case: "case" };
const LINKED = ["group", "target", "case", "evidence", "breach"];
const LINK_LABELS = { group: "Organization", target: "Target file", case: "Case", evidence: "Evidence", breach: "WELLHOUSE record" };

export function insignia(images, program) {
  const picture = images.portraitOf("program", program.id);
  const node = picture || !program.insignia ? images.visual(picture, "warren", true) : itemVisual({ image: `data:image/svg+xml,${encodeURIComponent(program.insignia)}` });
  node.classList.add("program-mark");
  return node;
}

function drawnIcon(drawing) {
  const node = itemVisual({ icon: "badges" });
  node.style.setProperty("--icon", `url("data:image/svg+xml,${encodeURIComponent(drawing)}")`);
  return node;
}

export function indexMark(images, program) {
  const key = program.icon ?? images.portraitOf("program", program.id)?.path ?? program.insignia;
  return key ? { key, draw: () => program.icon ? drawnIcon(program.icon) : insignia(images, program) } : undefined;
}

export function createProgramForms({ dialog, kicker, can, text, images, program, write, reload, openProgram }) {
  const objectivesOf = (row) => program().codes.list("objective").filter((goal) => goal.program === row.id);

  function openProgramForm(row) {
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
        ...(control ? [{ name: "authorities", label: "Special authorities", type: "checkboxes", options: program().codes.list("authority").filter(({ program: owner }) => !owner || owner === row?.id), value: row?.authorities ?? [] }] : []),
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

  const openReaders = (row) => dialog.formIn(kicker)(row.name, {
    heading: row.sac_only ? "Open to others" : "Hide from others",
    submitLabel: row.sac_only ? "Open to others" : "Hide from others",
    note: text(row.sac_only ? "warren.program.open" : "warren.program.hide"),
    fields: [],
    run: () => write("warren_program_readers", { p_id: row.id, p_sac_only: !row.sac_only })
  });

  return { objectivesOf, openProgramForm, openInsignia, openRetire, openReaders };
}

export function createProgramFile({ rootEl, scope, can, text, images, history, program, forms, programForms, discussion, assignments, reveal, reload, openLink, markOf }) {
  const bodyEl = part(rootEl, "body");
  const say = writeTo(part(rootEl, "status"));
  const field = createProjection({ label: "Program structure" });
  const fieldSwitch = projectionSwitch("program", () => void render());
  let drawId = 0;

  function recordPick(record) {
    const node = codedPick({ title: record.title, detail: [record.typeOf.label, record.statusOf.label, record.lead_name].filter(Boolean).join(" · "), code: record.code, tone: record.attention ? "warning" : record.statusOf.tone });
    node.addEventListener("click", () => reveal(record.id));
    return node;
  }

  const linkCard = (link) => link.label
    ? card({ label: LINK_LABELS[link.kind], title: link.label, description: [link.detail, link.note].filter(Boolean).join(" · "), action: "Open", onClick: () => void openLink(link).catch((error) => say(error.message)) })
    : element("p", "form-note", `${LINK_LABELS[link.kind]} linked. You do not have access to open it.`);

  function structureOf(row) {
    const data = program();
    const focus = { id: "program", glyph: "program", size: "core", name: row.name, detail: row.designation, picture: images.portraitOf("program", row.id)?.path, visual: () => insignia(images, row) };
    const members = data.people.filter((person) => person.programs.some(({ id }) => id === scope)).map((person) => ({ ...person, leads: person.programs.some(({ id, lead }) => id === scope && lead) })).toSorted((a, b) => b.leads - a.leads);
    const records = data.records.filter((record) => record.program === scope && !record.closed);
    const role = data.codes.of("role", "LEAD").label;
    return {
      layout: "core", focus,
      sectors: [
        { id: "members", label: text("warren.nav.personnel"), nodes: [
          ...(members.some(({ leads }) => leads) ? [] : [{ id: "open-lead", glyph: "open", name: "Vacant", detail: role, tone: "warning" }]),
          ...members.map((person) => agentNode(person, { detail: person.leads ? role : undefined, size: person.leads ? "lead" : "node" }))
        ] },
        ...[...Map.groupBy(records, (record) => record.kind)].map(([kind, rows]) => ({ id: kind, label: text(`warren.nav.${kind}`), nodes: rows.map((record) => ({
          id: `record-${record.id}`, glyph: RECORD_GLYPHS[kind] ?? "event", mono: "", name: record.title, code: record.code, detail: [record.code, record.statusOf.label].join(" · "), tone: record.attention ? "warning" : record.statusOf.tone,
          facts: factsOf([["Type", record.typeOf.label], ["Lead", record.lead_name], ["Open assignments", data.tasks.filter((task) => task.record === record.id).length]]),
          open: () => reveal(record.id)
        })) })),
        { id: "links", label: "Links", nodes: row.links.filter((link) => link.label).map((link, index) => ({ id: `link-${index}`, glyph: LINK_GLYPHS[link.kind] ?? "item", mono: "", name: link.label, code: LINK_LABELS[link.kind], detail: LINK_LABELS[link.kind], text: [link.detail, link.note].filter(Boolean).join(" · "), open: () => void openLink(link).catch((error) => say(error.message)) })) }
      ],
      links: [
        ...members.map((person) => ({ from: focus.id, to: `agent-${person.user_id}`, kind: person.leads ? "command" : "assigned", words: person.leads ? [role, role] : ["Members", "Member of"] })),
        ...records.map((record) => ({ from: focus.id, to: `record-${record.id}`, kind: "associate", words: [record.typeOf.label, "Program"] })),
        ...records.flatMap((record) => [...new Set([record.lead, ...record.team.map((member) => member.user_id)])].filter(Boolean).map((id) => ({ from: `agent-${id}`, to: `record-${record.id}`, kind: "assigned", words: id === record.lead ? ["Leads", "Lead"] : ["Assigned to", "Team"] }))),
        ...row.links.filter((link) => link.label).map((link, index) => ({ from: focus.id, to: `link-${index}`, kind: "cites", words: ["Linked", "Linked to"] }))
      ],
      names: { command: role, assigned: "Assigned", associate: "Program record", cites: "Linked", event: "Record", open: "Vacant", item: "Asset or linked record", runner: "Contact or target" }
    };
  }

  function facts(row) {
    const members = program().people.filter((person) => person.programs.some(({ id }) => id === scope));
    const lead = members.find((person) => person.programs.some(({ id, lead: leads }) => id === scope && leads));
    return [
      { term: program().codes.of("role", "LEAD").label, description: lead?.agent_name ?? "Vacant", tone: lead ? undefined : "warning" },
      { term: "Members", description: members.filter((person) => person !== lead).map((person) => person.agent_name).join(", ") || "None" },
      ...program().people.filter((person) => person.office).map((person) => ({ term: person.office, description: person.agent_name })),
      { term: "Special authorities", description: tagsOr(row.authorities.map((code) => ({ label: program().codes.of("authority", code).label, tone: "case" }))) },
      { term: "Established", description: getWorldDateLabel(row.created_at) },
      { term: "Classification", description: marking(markOf(scope)) }
    ];
  }

  function actions(row) {
    const documents = program().records.filter((record) => record.kind === DOCUMENT && record.program === scope && !record.closed);
    const picture = images.portraitOf("program", scope);
    return [
      ...documents.map((record) => [`Open ${record.typeOf.label.toLowerCase()}`, () => reveal(record.id)]),
      ...(!documents.length && mayFile(program(), can, DOCUMENT, scope) ? [["Write charter", () => forms.openRecord(DOCUMENT, { program: scope })]] : []),
      ...(row.can_manage ? [["Edit program", () => programForms.openProgramForm(row)], ["Change insignia", () => programForms.openInsignia(row)]] : []),
      ...(picture?.can_remove ? [["Remove insignia picture", () => void images.remove(picture).then(reload).catch((error) => say(error.message))]] : []),
      ...(row.can_hide ? [[row.sac_only ? "Open to others" : "Hide from others", () => programForms.openReaders(row)]] : []),
      ...(can("warren.control") ? [[row.retired_at ? "Reinstate program" : "Retire program", () => programForms.openRetire(row)]] : [])
    ];
  }

  function draw(row, log) {
    const data = program();
    const goals = programForms.objectivesOf(row);
    const working = data.records.filter((record) => record.program === scope && !record.closed && record.kind !== DOCUMENT);
    const tasks = data.tasks.filter((task) => (task.program ?? data.byId.get(task.record)?.program) === scope);
    const board = data.board.filter((entry) => entry.program === scope);
    const writes = row.can_write;
    if (fieldSwitch.on) field.draw(structureOf(row));
    bodyEl.replaceChildren(
      compose("header", "program-head", insignia(images, row), sheetHead(text("warren.marking"), row.name, element("p", "intro", row.designation), row.retired_at && element("p", "form-note", `Retired ${getWorldDateLabel(row.retired_at)}. Its records stay on file and cannot be changed.`), row.sac_only && element("p", "form-note", "Hidden from everyone but the SAC."))),
      ...actionBar([...actions(row), fieldSwitch.el]),
      fieldSwitch.on ? field.el : documentSheet({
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
          ...assignments.draw(tasks, { owner: { id: `program-${scope}`, program: scope }, title: row.name, say, canTick: writes, canEdit: writes, canAdd: writes, lead: (task) => data.byId.get(task.record)?.code, action: (task) => data.byId.has(task.record) && ["Open", () => reveal(task.record)], emptyText: "No assignment is open." })
        ],
        side: [
          blockHeading(`BOARD (${formatCount(board.length)})`),
          ...discussion.draw({ key: `program-${scope}`, entries: board, placeholder: `Write to everyone in ${row.name}`, emptyText: "No posts recorded.", posts: writes ? [["Post", { program: scope }], ...(row.can_manage ? [["Post as notice", { program: scope, kind: NOTICE }]] : [])] : [] }),
          log && historyBlock("HISTORY", log.notes.toReversed())
        ]
      })
    );
  }

  async function render() {
    const id = ++drawId;
    const row = program().programs.get(scope);
    if (!row) return bodyEl.replaceChildren(element("p", "form-note", "Loading…"));
    draw(row);
    if (!row.can_review) return;
    const log = await history("warren_program", scope).catch((error) => say(error.message));
    if (log && id === drawId) draw(row, log);
  }

  return { render, say, reset() { drawId += 1; field.reset(); say(""); bodyEl.replaceChildren(); } };
}
