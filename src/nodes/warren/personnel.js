import { blockHeading, cell, codedPick, compose, dataTable, element, linkButton, listOr, part, tag, writeTo } from "../../ui/dom.js";
import { renderBlock } from "../../ui/dialog.js";
import { dossier, fact, filePhoto, fileTabs } from "../../ui/dossier.js";
import { prose } from "../../ui/markdown.js";
import { formatCount, personLabel, personOptions } from "../../rules/format.js";
import { nodeAssignmentLabel } from "../../rules/roster.js";
import { entryField, noteField } from "../../rules/watchtower.js";
import { MEMBER, isNamed } from "../../rules/warren.js";

const PROSPECTIVE = ["CANDIDATE", "OBSERVATION"];

export function createPersonnelSection({ rootEl, dialog, files, images, personnel, recordOf, kicker, can, text, program, assignments, write, reveal, markOf }) {
  const addEl = part(rootEl, "add");
  const bodyEl = part(rootEl, "body");
  const say = writeTo(part(rootEl, "status"));
  const standing = (code) => program().codes.of("standing", code);
  const leadLabel = () => program().codes.of("role", "LEAD").label;
  const memberOf = (id) => program().members?.find((member) => member.user_id === id);

  function memberForm(member) {
    const control = can("warren.control");
    const settled = member && !PROSPECTIVE.includes(member.standing);
    const standings = program().codes.list("standing").filter(({ value }) => control || (settled ? value === member.standing : PROSPECTIVE.includes(value)));
    return {
      submitLabel: member ? "Save program file" : "Add agent",
      note: [text("warren.member"), text("warren.assessment")].filter(Boolean).join(" "),
      fields: [
        ...(member ? [] : [{ name: "user", label: "Agent", type: "select", options: personOptions(program().agents), searchable: true, required: true }]),
        { name: "standing", label: "Standing", type: "select", options: standings, value: member?.standing ?? "" },
        ...(control ? [{ name: "lead", label: "Program role", type: "select", value: member?.lead ? "lead" : "", options: [{ value: "", label: "Member" }, { value: "lead", label: leadLabel() }] }] : []),
        noteField("Responsibilities", { name: "duty", rows: 2, value: member?.duty ?? "" }),
        entryField("Assessment", { name: "assessment", value: member?.assessment ?? "" })
      ],
      run: (values) => write("warren_member", {
        p_user: member?.user_id ?? values.user,
        p_standing: values.standing,
        p_lead: control ? values.lead === "lead" : member?.lead ?? false,
        p_duty: values.duty || null,
        p_assessment: values.assessment || null
      })
    };
  }

  const openAdd = () => dialog.formIn(kicker)("Add agent", { heading: "Recommend or admit an agent", ...memberForm() });
  const recordsOf = (id) => program().records.filter((record) => !record.closed && isNamed(record, id));
  const tasksOf = (id) => program().tasks.filter((task) => task.assignee === id);
  const recordLink = (record) => linkButton(record.code, `Open ${record.code}: ${record.title}`, () => reveal(record.id));

  function workPick(record) {
    const node = codedPick({ title: record.title, detail: [record.typeOf.label, record.statusOf.label].join(" · "), code: record.code, tone: record.statusOf.tone });
    node.addEventListener("click", () => reveal(record.id));
    return node;
  }

  function programFile(member) {
    const working = recordsOf(member.user_id);
    const tasks = tasksOf(member.user_id);
    return [
      compose("section", "stack", blockHeading("RESPONSIBILITIES"), member.duty ? prose(member.duty, "brief") : element("p", "form-note", "No responsibilities recorded.")),
      compose("section", "stack", blockHeading("ASSESSMENT"), member.assessment ? prose(member.assessment, "brief") : element("p", "form-note", "No assessment recorded.")),
      compose("section", "stack", blockHeading(`WORKING ON (${formatCount(working.length)})`), listOr(working, (rows) => compose("div", "pick-list", ...rows.map((record) => workPick(record))), "Not named on an open record.")),
      compose("section", "stack", blockHeading(`ASSIGNMENTS (${formatCount(tasks.length)})`), ...assignments.draw(tasks, { say: files.say, canTick: can("warren.write"), after: files.refresh, lead: (task) => program().byId.get(task.record)?.code, action: (task) => program().byId.has(task.record) && ["Open", () => reveal(task.record)], emptyText: "No assignment is open." }))
    ];
  }

  async function openFile(id) {
    const view = {};
    const record = await recordOf(id).catch(console.error);
    const draw = () => {
      const member = memberOf(id);
      if (!member) return;
      const { run, ...form } = memberForm(member);
      const manage = () => [renderBlock({ type: "form", ...form, onSubmit: async (values) => {
        const notice = await run(values);
        files.refresh();
        files.say(notice ?? "Program file saved.");
      } })];
      return dossier({
        visual: filePhoto(images, record?.id, member.agent_name),
        code: nodeAssignmentLabel("warren"),
        name: personLabel(member.agent_name),
        tags: [standing(member.standing), ...(member.lead ? [{ label: leadLabel(), tone: "case" }] : [])].map(({ label, tone }) => ({ label, tone })),
        facts: [fact("Rank", member.rank), fact("Open records", formatCount(recordsOf(id).length)), fact("Open assignments", formatCount(tasksOf(id).length))],
        actions: personnel.canOpen(id) ? [["Open personnel file", () => void personnel.open(id)]] : [],
        main: can("warren.manage") ? [fileTabs(view, [{ id: "file", lead: true, label: "File", draw: () => programFile(member) }, { id: "manage", label: "Manage record", draw: manage }])] : programFile(member)
      });
    };
    files.open({ key: `program:${id}`, title: () => personLabel(memberOf(id)?.agent_name), kicker: `${kicker} // PROGRAM FILE`, clearance: markOf(), draw });
  }

  const fileLink = (person) => element("strong", "", memberOf(person.user_id) ? linkButton(person.agent_name, `Open the program file of ${person.agent_name}`, () => void openFile(person.user_id)) : person.agent_name);

  function memberRow(person) {
    const working = recordsOf(person.user_id);
    return compose("tr", "",
      compose("td", "", fileLink(person), person.lead && compose("span", "", " ", tag({ label: leadLabel(), tone: "case" }))),
      cell(person.rank),
      cell(person.duty ? prose(person.duty) : "—"),
      cell(working.length ? compose("span", "link-row", ...working.map(recordLink)) : "—"),
      cell(formatCount(tasksOf(person.user_id).length), "ledger-count"));
  }

  const fileRow = (member) => compose("tr", "",
    cell(fileLink(member)),
    cell(member.rank),
    cell(tag(standing(member.standing))),
    cell(member.assessment ? prose(member.assessment) : "—"));

  function render() {
    const { people, members = [], kinds } = program();
    addEl.hidden = !can("warren.manage");
    if (!kinds.size) return bodyEl.replaceChildren(element("p", "form-note", "Loading…"));
    const command = people.filter((person) => person.office);
    const serving = people.filter((person) => person.member);
    const others = members.filter((member) => member.standing !== MEMBER);
    bodyEl.replaceChildren(
      blockHeading("OVERSIGHT"),
      listOr(command, (rows) => compose("div", "card-grid", ...rows.map((person) => compose("div", "node-card", element("span", "node-card-label", person.office), element("strong", "node-card-title", person.agent_name), element("span", "node-card-description", person.rank)))), "No oversight office is filled."),
      blockHeading(`MEMBERS (${formatCount(serving.length)})`),
      dataTable(["Agent", "Rank", "Responsibilities", "Working on", "Assignments"], serving.map(memberRow), { name: "Program members", emptyText: "No members recorded." }),
      ...(program().members ? [blockHeading(`CANDIDATES AND FORMER MEMBERS (${formatCount(others.length)})`), dataTable(["Agent", "Rank", "Standing", "Assessment"], others.map(fileRow), { name: "Candidates and former members", emptyText: "No candidates or former members recorded." })] : [])
    );
  }

  addEl.addEventListener("click", openAdd);

  return { render, say, reset: () => { say(""); bodyEl.replaceChildren(); } };
}
