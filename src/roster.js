import { cell, compose, element, fillGroups, flagTags, headRow, noteRow, rowGroup } from "./ui/dom.js";
import { personLabel, plural } from "./rules/format.js";
import { groupFieldRoster, rosterFlagCounts } from "./rules/roster.js";

export function createRoster({ dialog, rpc, getAccess }) {
  const show = (blocks, stats) => dialog.open({ kicker: "NCFO // ROSTER", title: "Night City Field Office", stats, blocks });
  function render(roster) {
    const table = compose("table", "ledger", compose("thead", "", headRow(["Agent", "Rank", "Permission flags", "Post"])));
    table.setAttribute("aria-label", "Night City Field Office roster by NODE");
    const groups = groupFieldRoster(roster, getAccess().leadershipPosts).map(({ label, icon, people, vacant }) => {
      const rows = [
        ...people.map((person) => compose("tr", "", cell(compose("span", "ledger-name", personLabel(person.agent_name), person.loanFrom && element("small", "data-label", person.loanFrom))), cell(person.acting_sac ? "Acting Special Agent in Charge" : person.rank), cell(person.permission_flags?.length ? flagTags(person.permission_flags) : "-"), cell(person.postLabel ?? "-"))),
        ...vacant.map((post) => compose("tr", "", cell(element("span", "data-label", "Vacant")), cell("-"), cell("-"), cell(post)))
      ];
      return rowGroup({ label, icon, count: plural(people.length, "agent"), columns: 4 }, rows.length ? rows : [noteRow("None", 4)]);
    });
    fillGroups(table, groups, "No agents on file.");
    show([{ type: "content", content: compose("div", "table-wrap", table) }], [{ label: "Agents", value: String(roster.length) }, ...rosterFlagCounts(roster)]);
  }

  async function open(buttonEl) {
    const access = getAccess();
    buttonEl.disabled = true;
    try {
      const rows = await rpc("field_roster_by_node");
      if (access === getAccess() && buttonEl.checkVisibility()) render(rows);
    } catch (error) {
      if (access === getAccess() && buttonEl.checkVisibility()) show([{ type: "facts", items: [{ label: "Could not load the roster", value: error.message, wide: true }] }]);
    } finally {
      buttonEl.disabled = false;
    }
  }

  return { open };
}
