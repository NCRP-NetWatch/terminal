import { blockHeading, cell, codedPick, compose, dataTable, element, linkButton, listOr, part, tagList, writeTo } from "../../ui/dom.js";
import { renderBlock } from "../../ui/dialog.js";
import { dossier, fact, filePhoto, fileTabs } from "../../ui/dossier.js";
import { prose } from "../../ui/markdown.js";
import { formatCount, personLabel, personOptions } from "../../rules/format.js";
import { nodeAssignmentLabel } from "../../rules/roster.js";
import { entryField, noteField } from "../../rules/watchtower.js";
import { MEMBER, isNamed } from "../../rules/warren.js";

const PROSPECTIVE = ["CANDIDATE", "OBSERVATION"];

export function createPersonnelSection({ rootEl, scope, dialog, files, images, personnel, recordOf, kicker, can, may, text, program, assignments, write, reveal, markOf }) {
  const addEl = part(rootEl, "add");
  const bodyEl = part(rootEl, "body");
  const say = writeTo(part(rootEl, "status"));
  const standing = (code) => program().codes.of("standing", code);
  const leadLabel = () => program().codes.of("role", "LEAD").label;
  const memberOf = (id, user) => program().members?.find((member) => member.program === id && member.user_id === user);
  const nameOf = (id) => program().programs.get(id)?.name;

  function memberForm(member) {
    const taken = new Set(program().members.filter((entry) => entry.program === scope).map((entry) => entry.user_id));
    const control = can("warren.control");
    const settled = member && !PROSPECTIVE.includes(member.standing);
    const standings = program().codes.list("standing").filter(({ value }) => control || (settled ? value === member.standing : PROSPECTIVE.includes(value)));
    return {
      submitLabel: member ? "Save member file" : "Add agent",
      note: [text("warren.member"), text("warren.assessment")].filter(Boolean).join(" "),
      fields: [
        ...(member ? [] : [{ name: "user", label: "Agent", type: "select", options: personOptions(program().eligible.filter((person) => !taken.has(person.user_id))), searchable: true, required: true }]),
        { name: "standing", label: "Standing", type: "select", options: standings, value: member?.standing ?? "" },
        ...(control ? [{ name: "lead", label: "Program role", type: "select", value: member?.lead ? "lead" : "", options: [{ value: "", label: "Member" }, { value: "lead", label: leadLabel() }] }] : []),
        noteField("Responsibilities", { name: "duty", rows: 2, value: member?.duty ?? "" }),
        entryField("Assessment", { name: "assessment", value: member?.assessment ?? "" })
      ],
      run: (values) => write("warren_member", {
        p_program: member?.program ?? scope,
        p_user: member?.user_id ?? values.user,
        p_standing: values.standing,
        p_lead: control ? values.lead === "lead" : member?.lead ?? false,
        p_duty: values.duty || null,
        p_assessment: values.assessment || null
      })
    };
  }

  const openAdd = () => dialog.formIn(kicker)(nameOf(scope), { heading: "Recommend or admit an agent", ...memberForm() });
  const within = (id) => (item) => !id || (item.program ?? program().byId.get(item.record)?.program) === id;
  const recordsOf = (user, id = scope) => program().records.filter((record) => !record.closed && isNamed(record, user)).filter(within(id));
  const tasksOf = (user, id = scope) => program().tasks.filter((task) => task.assignee === user).filter(within(id));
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

  async function openFile(held, id) {
    const view = {};
    const record = await recordOf(id).catch(console.error);
    const draw = () => {
      const member = memberOf(held, id);
      if (!member) return;
      const { run, ...form } = memberForm(member);
      const manage = () => [renderBlock({ type: "form", ...form, onSubmit: async (values) => {
        const notice = await run(values);
        files.refresh();
        files.say(notice ?? "Member file saved.");
      } })];
      return dossier({
        visual: filePhoto(images, record?.id, member.agent_name),
        code: `${nodeAssignmentLabel("warren")} // ${nameOf(held)}`,
        name: personLabel(member.agent_name),
        tags: [standing(member.standing), ...(member.lead ? [{ label: leadLabel(), tone: "case" }] : [])].map(({ label, tone }) => ({ label, tone })),
        facts: [fact("Rank", member.rank), fact("Open records", formatCount(recordsOf(id, held).length)), fact("Open assignments", formatCount(tasksOf(id, held).length))],
        actions: personnel.canOpen(id) ? [["Open personnel file", () => void personnel.open(id)]] : [],
        main: may("manage", held) ? [fileTabs(view, [{ id: "file", lead: true, label: "File", draw: () => programFile(member) }, { id: "manage", label: "Manage record", draw: manage }])] : programFile(member)
      });
    };
    files.open({ key: `program:${held}:${id}`, title: () => personLabel(memberOf(held, id)?.agent_name), kicker: `${kicker} // MEMBER FILE`, clearance: markOf(held), draw });
  }

  const nameCell = (person) => cell(element("strong", "", personnel.link(person.user_id, person.agent_name)));

  function memberships(person) {
    return tagList(person.programs.map(({ id, lead }) => ({
      label: [nameOf(id), lead && leadLabel()].filter(Boolean).join(" · "), tone: lead ? "case" : undefined,
      ...(memberOf(id, person.user_id) && { onClick: () => void openFile(id, person.user_id), ariaLabel: `Open the ${nameOf(id)} member file of ${person.agent_name}` })
    })));
  }

  const workCells = (person) => {
    const working = recordsOf(person.user_id);
    return [cell(working.length ? compose("span", "link-row", ...working.map(recordLink)) : "—"), cell(formatCount(tasksOf(person.user_id).length), "ledger-count")];
  };

  const agentRow = (person) => compose("tr", "", nameCell(person), cell(person.rank), cell(person.programs.length ? memberships(person) : "—"), ...workCells(person));

  function fileLink(person, label) {
    return memberOf(scope, person.user_id) ? linkButton(label, `Open the ${nameOf(scope)} member file of ${person.agent_name}`, () => void openFile(scope, person.user_id)) : label;
  }

  function memberRow(person) {
    const { lead, duty } = person.programs.find(({ id }) => id === scope);
    return compose("tr", "", nameCell(person), cell(person.rank), cell(fileLink(person, lead ? leadLabel() : standing(MEMBER).label)), cell(duty ? prose(duty) : "—"), ...workCells(person));
  }

  const standingRow = (member) => compose("tr", "", nameCell(member), cell(member.rank), cell(fileLink(member, standing(member.standing).label)), cell(member.assessment ? prose(member.assessment) : "—"));

  function overall({ people }) {
    const command = people.filter((person) => person.office);
    const serving = people.filter((person) => person.programs.length || !person.office);
    return [
      blockHeading("OVERSIGHT"),
      listOr(command, (rows) => compose("div", "card-grid", ...rows.map((person) => compose("div", "node-card", element("span", "node-card-label", person.office), element("strong", "node-card-title", person.agent_name), element("span", "node-card-description", person.rank)))), "No oversight office is filled."),
      blockHeading(`AGENTS (${formatCount(serving.length)})`),
      dataTable(["Agent", "Rank", "Programs", "Working on", "Assignments"], serving.map(agentRow), { name: "Agents assigned to WARREN", emptyText: "No agents recorded." })
    ];
  }

  function membership({ people, members }) {
    const serving = people.filter((person) => person.programs.some(({ id }) => id === scope));
    const others = members?.filter((member) => member.program === scope && member.standing !== MEMBER) ?? [];
    return [
      blockHeading(`MEMBERS (${formatCount(serving.length)})`),
      dataTable(["Agent", "Rank", "Program role", "Responsibilities", "Working on", "Assignments"], serving.map(memberRow), { name: "Members of the program", emptyText: "No members recorded." }),
      ...(members ? [blockHeading(`CANDIDATES AND FORMER MEMBERS (${formatCount(others.length)})`), dataTable(["Agent", "Rank", "Standing", "Assessment"], others.map(standingRow), { name: "Candidates and former members", emptyText: "No candidates or former members recorded." })] : [])
    ];
  }

  function render() {
    const data = program();
    addEl.hidden = !scope || !may("manage", scope);
    bodyEl.replaceChildren(...(!data.kinds.size ? [element("p", "form-note", "Loading…")] : scope ? membership(data) : overall(data)));
  }

  addEl.addEventListener("click", openAdd);

  return { render, say, reset: () => { say(""); bodyEl.replaceChildren(); } };
}
