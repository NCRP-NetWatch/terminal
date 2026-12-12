import { cell, columnsOf, compose, countStrip, element, fillGroups, linkButton, part, rowGroup, tag, toned } from "../../ui/dom.js";
import { setOptions } from "../../ui/fields.js";
import { removalForm } from "../../ui/forms.js";
import { getWorldDateLabel, getWorldTimeLabel } from "../../rules/dates.js";
import { agentLabel, formatCount, formatList, plural, recordCode, sumOf, textMatcher } from "../../rules/format.js";
import { noteField } from "../../rules/watchtower.js";
import { codexOptions } from "../../rules/codex.js";

const LOADING = "Loading the breach log…";
const breachCode = (breach) => recordCode("BR", breach.id);
const agentNames = (breach) => breach.agents.map(({ agent_name: name }) => agentLabel(name));

export function createBreachLog({ rootEl, dialog, can, text, getCodes, getCodex, getUserId, write }) {
  const searchEl = part(rootEl, "search");
  const viewEl = part(rootEl, "view");
  const tableEl = part(rootEl, "list");
  const kicker = rootEl.querySelector(".kicker").textContent;
  const outcome = (code) => getCodes().get("breach", code) ?? { label: code };
  let breaches = [];
  let agents = [];
  let notice = LOADING;

  const canEdit = (breach) => breach.recorded_by === getUserId() || can("watchtower.control");

  function fields(breach) {
    const [first, ...relays] = codexOptions(getCodex(), "relay").filter(({ value }) => !value || value === breach?.relay || getCodex().entry("relay", value).breach);
    const roster = [...agents, ...(breach?.agents ?? []).filter((entry) => !agents.some(({ user_id: id }) => id === entry.user_id))];
    return [
      { name: "relay", label: "Relay", type: "select", value: breach?.relay ?? "", options: [first, ...relays], required: true },
      { name: "outcome", label: "Outcome", type: "select", value: breach?.outcome, options: getCodes().list("breach") },
      { name: "hostiles", label: "Hostile runners (0–99)", type: "number", inputMode: "numeric", min: 0, max: 99, step: 1, required: true, value: breach?.hostiles ?? "" },
      { name: "agents", label: "Agents on the wall", type: "checkboxes", value: breach?.agents.map(({ user_id: id }) => id) ?? [getUserId()], options: roster.map(({ user_id: value, agent_name: name }) => ({ value, label: agentLabel(name) })) },
      { ...noteField("Notes"), value: breach?.notes ?? "" }
    ];
  }

  const save = (breach) => ({ relay, outcome: code, hostiles, agents: chosen, text }) => write("watchtower_breach_save", { p_id: breach?.id ?? null, p_relay: relay, p_outcome: code, p_agents: chosen, p_notes: text, p_seen: breach?.updated_at ?? null, p_hostiles: Number(hostiles) });

  function openBreach(breach) {
    const form = dialog.form({ submitLabel: breach ? "Save breach" : "Record breach", note: breach ? "" : text("wellhouse.blackwall.record"), fields: fields(breach), run: save(breach) });
    if (!breach || !can("watchtower.control")) return dialog.open({ kicker, title: breach ? breachCode(breach) : "Record breach", blocks: [form] });
    dialog.open({
      kicker,
      title: breachCode(breach),
      blocks: [{ type: "tabs", id: "breach", heading: "Breach", tabs: [
        { id: "edit", label: "Edit", block: form },
        { id: "remove", label: "Remove", block: dialog.form({ ...removalForm("breach", "the breach log"), run: () => write("watchtower_breach_remove", { p_id: breach.id }) }) }
      ] }]
    });
  }

  function breachRow(breach) {
    const { label, tone } = outcome(breach.outcome);
    const time = element("time", "", getWorldTimeLabel(breach.created_at));
    time.dateTime = breach.created_at;
    return compose("tr", "",
      toned(cell(time, "log-time"), tone),
      cell(canEdit(breach) ? linkButton(breachCode(breach), `Edit ${breachCode(breach)}`, () => openBreach(breach)) : breachCode(breach), "ledger-fit"),
      cell(tag({ label, tone }), "ledger-fit"),
      cell(breach.relay),
      cell(breach.hostiles == null ? "—" : formatCount(breach.hostiles), "ledger-count"),
      cell(formatList(agentNames(breach)) || "—"),
      cell(breach.notes ?? ""),
      cell(agentLabel(breach.recorder_name), "ledger-fit")
    );
  }

  function render() {
    const matches = textMatcher(searchEl.value);
    const shown = breaches.filter((breach) => (!viewEl.value || breach.outcome === viewEl.value) && matches([breach.relay, breach.notes, breachCode(breach), outcome(breach.outcome).label, breach.recorder_name, ...agentNames(breach)]));
    const columns = columnsOf(tableEl);
    const groups = [...Map.groupBy(shown, (breach) => getWorldDateLabel(breach.created_at))].map(([label, rows]) => rowGroup({ label, count: plural(rows.length, "breach", "breaches"), columns }, rows.map(breachRow)));
    countStrip([["Breaches", shown.length], ["Hostile runners", sumOf(shown, (breach) => breach.hostiles ?? 0)], ...getCodes().list("breach").map(({ value, label }) => [label, shown.filter((breach) => breach.outcome === value).length])], part(rootEl, "stats"));
    fillGroups(tableEl, groups, notice || (breaches.length ? "No breaches match this view." : "No breaches recorded."));
  }

  part(rootEl, "add").addEventListener("click", () => openBreach());
  for (const control of [searchEl, viewEl]) control.addEventListener("input", render);

  return {
    setData(rows, roster) {
      breaches = rows;
      agents = roster;
      notice = "";
      setOptions(viewEl, [{ value: "", label: "All outcomes" }, ...getCodes().list("breach")]);
      render();
    },
    reset() {
      breaches = [];
      agents = [];
      notice = LOADING;
      searchEl.value = "";
      viewEl.value = "";
      render();
    }
  };
}
