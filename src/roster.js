import { cell, compose, element, fillGroups, flagTags, noteRow, rowGroup, tableWrap } from "./ui/dom.js";
import { shortCode } from "./ui/navigation.js";
import { personLabel, plural } from "./rules/format.js";
import { groupFieldRoster, rosterFlagCounts } from "./rules/roster.js";

export function createRoster({ dialog, rpc, getAccess }) {
  const show = (blocks, stats) => dialog.open({ kicker: "NCFO // ROSTER", title: "Night City Field Office", stats, blocks });
  function ledger(title, columns, groups) {
    const wrap = tableWrap(columns, element("tbody"));
    const table = wrap.querySelector("table");
    table.className = "ledger";
    table.setAttribute("aria-label", title);
    fillGroups(table, groups, "No agents recorded.");
    return compose("section", "stack", element("h3", "block-heading", title), wrap);
  }

  function render(roster) {
    const { leadershipPosts, ncfoRanks } = getAccess();
    const assignments = groupFieldRoster(roster, leadershipPosts).map(({ label, icon, code, title, people, vacant }) => {
      const group = code ? compose("span", "", element("small", "nav-code", `${shortCode(code)} `), title) : label;
      const rows = [
        ...people.map((person) => compose("tr", "", cell(person.postLabel ?? "—"), cell(compose("span", "ledger-name", personLabel(person.agent_name), person.loanFrom && element("small", "data-label", person.loanFrom))), cell(person.permission_flags?.length ? flagTags(person.permission_flags) : "—"))),
        ...vacant.map((post) => compose("tr", "", cell(post), cell(element("span", "data-label", "Vacant")), cell("—")))
      ];
      return rowGroup({ label: group, icon, count: plural(people.length, "agent"), columns: 3 }, rows.length ? rows : [noteRow("None", 3)]);
    });
    const ranks = ncfoRanks.toReversed().map((rank) => {
      const people = roster.filter((person) => person.rank === rank);
      const rows = people.map((person) => compose("tr", "", cell(compose("span", "ledger-name", personLabel(person.agent_name), person.acting_sac && element("small", "data-label", "Acting Special Agent in Charge")))));
      return rowGroup({ label: rank, count: plural(people.length, "agent"), columns: 1 }, rows.length ? rows : [noteRow("None", 1)]);
    });
    const content = compose("div", "split-layout roster-split", ledger("Leadership and assignments", ["Post", "Agent", "Permission Flags"], assignments), ledger("Agents", ["Agent"], ranks));
    show([{ type: "content", content }], [{ label: "Agents", value: String(roster.length) }, ...rosterFlagCounts(roster)]);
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
