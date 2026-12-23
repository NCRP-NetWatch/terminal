import { blockHeading, card, cell, compose, element, fillRows, linkButton, listOr, part, tableWrap, tag, writeTo } from "../../ui/dom.js";
import { prose } from "../../ui/markdown.js";
import { formatCount, personOptions } from "../../rules/format.js";
import { entryField, noteField } from "../../rules/watchtower.js";
import { MEMBER, isNamed } from "../../rules/warren.js";

const PROSPECTIVE = ["CANDIDATE", "OBSERVATION"];

export function createPersonnelSection({ rootEl, dialog, kicker, can, text, program, write, reveal }) {
  const addEl = part(rootEl, "add");
  const bodyEl = part(rootEl, "body");
  const say = writeTo(part(rootEl, "status"));
  const standing = (code) => program().codes.of("standing", code);

  function openMember(member) {
    const control = can("warren.control");
    const settled = member && !PROSPECTIVE.includes(member.standing);
    const standings = program().codes.list("standing").filter(({ value }) => control || (settled ? value === member.standing : PROSPECTIVE.includes(value)));
    dialog.formIn(kicker)(member?.agent_name ?? "Add agent", {
      heading: member ? "Program file" : "Recommend or admit an agent",
      submitLabel: "Save",
      note: [text("warren.member"), text("warren.assessment")].filter(Boolean).join(" "),
      fields: [
        ...(member ? [] : [{ name: "user", label: "Agent", type: "select", options: personOptions(program().agents), searchable: true, required: true }]),
        { name: "standing", label: "Standing", type: "select", options: standings, value: member?.standing ?? "" },
        ...(control ? [{ name: "lead", label: "Program role", type: "select", value: member?.lead ? "lead" : "", options: [{ value: "", label: "Member" }, { value: "lead", label: program().codes.of("role", "LEAD").label }] }] : []),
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
    });
  }

  const openFile = (member) => can("warren.manage") ? openMember(member) : dialog.open({ kicker, title: member.agent_name, blocks: [{ type: "facts", items: [
    { label: "Standing", value: [standing(member.standing).label, member.lead && program().codes.of("role", "LEAD").label].filter(Boolean).join(" · "), wide: true },
    { label: "Responsibilities", value: member.duty || "—", wide: true },
    { label: "Assessment", value: member.assessment || "—", wide: true }
  ] }] });

  const recordLink = (record) => linkButton(record.code, `Open ${record.code}: ${record.title}`, () => reveal(record.id));

  function memberRow(person) {
    const managed = program().members?.find((member) => member.user_id === person.user_id);
    const working = program().records.filter((record) => !record.closed && isNamed(record, person.user_id));
    const tasks = program().tasks.filter((task) => task.assignee === person.user_id).length;
    return compose("tr", "",
      compose("td", "", element("strong", "", managed ? linkButton(person.agent_name, `Open the program file of ${person.agent_name}`, () => openFile(managed)) : person.agent_name), person.lead && compose("span", "", " ", tag({ label: program().codes.of("role", "LEAD").label, tone: "case" }))),
      cell(person.rank),
      cell(person.duty ? prose(person.duty) : "—"),
      cell(working.length ? compose("span", "program-links", ...working.map(recordLink)) : "—"),
      cell(formatCount(tasks), "ledger-count"));
  }

  const fileRow = (member) => compose("tr", "",
    compose("td", "", element("strong", "", linkButton(member.agent_name, `Open the program file of ${member.agent_name}`, () => openFile(member)))),
    cell(member.rank),
    cell(tag(standing(member.standing))),
    cell(member.assessment ? prose(member.assessment) : "—"));

  function table(labels, rows, label, emptyText) {
    const wrap = tableWrap(labels, element("tbody"));
    wrap.querySelector("table").setAttribute("aria-label", label);
    fillRows(wrap.querySelector("tbody"), rows, emptyText);
    return wrap;
  }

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
      table(["Agent", "Rank", "Responsibilities", "Working on", "Assignments"], serving.map(memberRow), "Program members", "No members recorded."),
      ...(program().members ? [blockHeading(`CANDIDATES AND FORMER MEMBERS (${formatCount(others.length)})`), table(["Agent", "Rank", "Standing", "Assessment"], others.map(fileRow), "Candidates and former members", "No candidates or former members recorded.")] : [])
    );
  }

  addEl.addEventListener("click", () => openMember());

  return { render, say, reset: () => { say(""); bodyEl.replaceChildren(); } };
}
