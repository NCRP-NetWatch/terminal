import { blockHeading, cell, codedPick, compose, dataTable, element, linkButton, listOr, part, tag, tagList, writeTo } from "../../ui/dom.js";
import { renderBlock } from "../../ui/dialog.js";
import { dossier, fact, filePhoto, fileTabs } from "../../ui/dossier.js";
import { prose } from "../../ui/markdown.js";
import { formatCount, personLabel, personOptions } from "../../rules/format.js";
import { nodeAssignmentLabel } from "../../rules/roster.js";
import { entryField, noteField } from "../../rules/watchtower.js";
import { MEMBER, isNamed, scopeId } from "../../rules/warren.js";

const PROSPECTIVE = ["CANDIDATE", "OBSERVATION"];

export function createPersonnelSection({ rootEl, dialog, files, images, personnel, recordOf, kicker, can, may, text, program, assignments, write, reveal, markOf }) {
  const addEl = part(rootEl, "add");
  const bodyEl = part(rootEl, "body");
  const say = writeTo(part(rootEl, "status"));
  const standing = (code) => program().codes.of("standing", code);
  const leadLabel = () => program().codes.of("role", "LEAD").label;
  const memberOf = (scope, id) => program().members?.find((member) => member.program === scope && member.user_id === id);
  const nameOf = (scope) => program().programs.get(scope)?.name;
  const managed = () => [...program().programs.keys()].filter((id) => may("manage", id));

  function memberForm(member, scopes = [], draft) {
    const scope = member?.program ?? scopeId(draft?.program) ?? scopes[0];
    const taken = new Set(program().members.filter((entry) => entry.program === scope).map((entry) => entry.user_id));
    const held = member ?? draft;
    const control = can("warren.control");
    const settled = member && !PROSPECTIVE.includes(member.standing);
    const standings = program().codes.list("standing").filter(({ value }) => control || (settled ? value === member.standing : PROSPECTIVE.includes(value)));
    return {
      submitLabel: member ? "Save member file" : "Add agent",
      note: [text("warren.member"), text("warren.assessment")].filter(Boolean).join(" "),
      fields: [
        ...(scopes.length > 1 ? [{ name: "program", label: "Program", type: "select", value: String(scope), options: scopes.map((id) => ({ value: String(id), label: nameOf(id) })) }] : []),
        ...(member ? [] : [{ name: "user", label: "Agent", type: "select", options: personOptions(program().eligible.filter((person) => !taken.has(person.user_id))), searchable: true, required: true, value: draft?.user }]),
        { name: "standing", label: "Standing", type: "select", options: standings, value: held?.standing ?? "" },
        ...(control ? [{ name: "lead", label: "Program role", type: "select", value: held?.lead ? "lead" : "", options: [{ value: "", label: "Member" }, { value: "lead", label: leadLabel() }] }] : []),
        noteField("Responsibilities", { name: "duty", rows: 2, value: held?.duty ?? "" }),
        entryField("Assessment", { name: "assessment", value: held?.assessment ?? "" })
      ],
      onChange(values) { if (values.program !== undefined && scopeId(values.program) !== scope) openAdd(values); },
      run: (values) => write("warren_member", {
        p_program: scope,
        p_user: member?.user_id ?? values.user,
        p_standing: values.standing,
        p_lead: control ? values.lead === "lead" : member?.lead ?? false,
        p_duty: values.duty || null,
        p_assessment: values.assessment || null
      })
    };
  }

  const openAdd = (draft) => dialog.formIn(kicker)("Add agent", { heading: "Recommend or admit an agent", ...memberForm(undefined, managed(), draft) });
  const within = (scope) => (item) => scope === undefined || (item.program ?? program().byId.get(item.record)?.program) === scope;
  const recordsOf = (id, scope) => program().records.filter((record) => !record.closed && isNamed(record, id)).filter(within(scope));
  const tasksOf = (id, scope) => program().tasks.filter((task) => task.assignee === id).filter(within(scope));
  const recordLink = (record) => linkButton(record.code, `Open ${record.code}: ${record.title}`, () => reveal(record.id));

  function workPick(record) {
    const node = codedPick({ title: record.title, detail: [record.typeOf.label, record.statusOf.label].join(" · "), code: record.code, tone: record.statusOf.tone });
    node.addEventListener("click", () => reveal(record.id));
    return node;
  }

  function programFile(member) {
    const working = recordsOf(member.user_id, member.program);
    const tasks = tasksOf(member.user_id, member.program);
    return [
      compose("section", "stack", blockHeading("RESPONSIBILITIES"), member.duty ? prose(member.duty, "brief") : element("p", "form-note", "No responsibilities recorded.")),
      compose("section", "stack", blockHeading("ASSESSMENT"), member.assessment ? prose(member.assessment, "brief") : element("p", "form-note", "No assessment recorded.")),
      compose("section", "stack", blockHeading(`WORKING ON (${formatCount(working.length)})`), listOr(working, (rows) => compose("div", "pick-list", ...rows.map((record) => workPick(record))), "Not named on an open record.")),
      compose("section", "stack", blockHeading(`ASSIGNMENTS (${formatCount(tasks.length)})`), ...assignments.draw(tasks, { say: files.say, canTick: may("write", member.program), after: files.refresh, lead: (task) => program().byId.get(task.record)?.code, action: (task) => program().byId.has(task.record) && ["Open", () => reveal(task.record)], emptyText: "No assignment is open." }))
    ];
  }

  async function openFile(scope, id) {
    const view = {};
    const record = await recordOf(id).catch(console.error);
    const draw = () => {
      const member = memberOf(scope, id);
      if (!member) return;
      const { run, ...form } = memberForm(member);
      const manage = () => [renderBlock({ type: "form", ...form, onSubmit: async (values) => {
        const notice = await run(values);
        files.refresh();
        files.say(notice ?? "Member file saved.");
      } })];
      return dossier({
        visual: filePhoto(images, record?.id, member.agent_name),
        code: `${nodeAssignmentLabel("warren")} // ${nameOf(scope)}`,
        name: personLabel(member.agent_name),
        tags: [standing(member.standing), ...(member.lead ? [{ label: leadLabel(), tone: "case" }] : [])].map(({ label, tone }) => ({ label, tone })),
        facts: [fact("Rank", member.rank), fact("Open records", formatCount(recordsOf(id, scope).length)), fact("Open assignments", formatCount(tasksOf(id, scope).length))],
        actions: personnel.canOpen(id) ? [["Open personnel file", () => void personnel.open(id)]] : [],
        main: may("manage", scope) ? [fileTabs(view, [{ id: "file", lead: true, label: "File", draw: () => programFile(member) }, { id: "manage", label: "Manage record", draw: manage }])] : programFile(member)
      });
    };
    files.open({ key: `program:${scope}:${id}`, title: () => personLabel(memberOf(scope, id)?.agent_name), kicker: `${kicker} // MEMBER FILE`, clearance: markOf(), draw });
  }

  const nameCell = (person) => cell(element("strong", "", personnel.link(person.user_id, person.agent_name)));

  function memberships(person) {
    return tagList(person.programs.map(({ id, lead }) => ({
      label: [nameOf(id), lead && leadLabel()].filter(Boolean).join(" · "), tone: lead ? "case" : undefined,
      ...(memberOf(id, person.user_id) && { onClick: () => void openFile(id, person.user_id), ariaLabel: `Open the ${nameOf(id)} member file of ${person.agent_name}` })
    })));
  }

  function duties(person) {
    const rows = person.programs.filter(({ duty }) => duty);
    return rows.length ? compose("div", "stack", ...rows.flatMap(({ id, duty }) => [rows.length > 1 && element("span", "data-label", nameOf(id)), prose(duty)]).filter(Boolean)) : "—";
  }

  function agentRow(person) {
    const working = recordsOf(person.user_id);
    return compose("tr", "",
      nameCell(person),
      cell(person.rank),
      cell(person.programs.length ? memberships(person) : "—"),
      cell(duties(person)),
      cell(working.length ? compose("span", "link-row", ...working.map(recordLink)) : "—"),
      cell(formatCount(tasksOf(person.user_id).length), "ledger-count"));
  }

  const standingRow = (member) => compose("tr", "",
    nameCell(member),
    cell(member.rank),
    cell(linkButton(nameOf(member.program), `Open the ${nameOf(member.program)} member file of ${member.agent_name}`, () => void openFile(member.program, member.user_id))),
    cell(tag(standing(member.standing))),
    cell(member.assessment ? prose(member.assessment) : "—"));

  function render() {
    const { people, members = [], kinds } = program();
    addEl.hidden = !managed().length;
    if (!kinds.size) return bodyEl.replaceChildren(element("p", "form-note", "Loading…"));
    const command = people.filter((person) => person.office);
    const serving = people.filter((person) => person.programs.length || !person.office);
    const others = members.filter((member) => member.standing !== MEMBER);
    bodyEl.replaceChildren(
      blockHeading("OVERSIGHT"),
      listOr(command, (rows) => compose("div", "card-grid", ...rows.map((person) => compose("div", "node-card", element("span", "node-card-label", person.office), element("strong", "node-card-title", person.agent_name), element("span", "node-card-description", person.rank)))), "No oversight office is filled."),
      blockHeading(`AGENTS (${formatCount(serving.length)})`),
      dataTable(["Agent", "Rank", "Programs", "Responsibilities", "Working on", "Assignments"], serving.map(agentRow), { name: "Agents assigned to WARREN", emptyText: "No agents recorded." }),
      ...(program().members ? [blockHeading(`CANDIDATES AND FORMER MEMBERS (${formatCount(others.length)})`), dataTable(["Agent", "Rank", "Program", "Standing", "Assessment"], others.map(standingRow), { name: "Candidates and former members", emptyText: "No candidates or former members recorded." })] : [])
    );
  }

  addEl.addEventListener("click", () => openAdd());

  return { render, say, reset: () => { say(""); bodyEl.replaceChildren(); } };
}
