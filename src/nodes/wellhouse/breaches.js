import { cell, compose, countStrip, fillDays, kickerOf, linkButton, logTimeCell, part, tag } from "../../ui/dom.js";
import { setOptions } from "../../ui/fields.js";
import { removalForm, showField } from "../../ui/forms.js";
import { editTabs } from "../../ui/dialog.js";
import { prose } from "../../ui/markdown.js";
import { NONE, agentLabel, codedTitle, formatCount, formatList, noneShown, recordCode, sumOf, textMatcher, toOptions } from "../../rules/format.js";
import { ROUTINE, assessment, breachNotes } from "../../rules/breach.js";
import { noteField } from "../../rules/watchtower.js";
import { codexOptions } from "../../rules/codex.js";
import { fromWorldInputKeeping, toWorldInput } from "../../rules/dates.js";

const LOADING = "Loading the breach log…";
const breachCode = (breach) => recordCode("BR", breach.id);
const agentNames = (breach) => breach.agents.map(({ agent_name: name }) => agentLabel(name));
const openedAt = (breach) => breach.occurred_at ?? breach.created_at;

export function createBreachLog({ rootEl, dialog, can, text, getCodes, getCodex, getCases, openCase, getUserId, write }) {
  const searchEl = part(rootEl, "search");
  const viewEl = part(rootEl, "view");
  const tableEl = part(rootEl, "list");
  const kicker = kickerOf(rootEl);
  const priorities = () => getCodes().all("breach_priority");
  const outcome = (code) => getCodes().of("breach", code);
  let breaches = [];
  let agents = [];
  let notice = LOADING;

  const canEdit = (breach) => breach.recorded_by === getUserId() || can("watchtower.investigate");
  const caseOptions = (breach) => {
    const open = toOptions(getCases().filter((item) => item.status !== "CLOSED" || item.id === breach?.case_id), codedTitle);
    const kept = breach?.case_id && !open.some(({ value }) => value === String(breach.case_id)) ? [{ value: String(breach.case_id), label: breach.case_code }] : [];
    return [NONE, ...kept, ...open];
  };
  const linkFields = (breach) => [
    { name: "occurred", label: "Incident time (Pacific)", type: "datetime-local", required: true, value: toWorldInput(breach ? openedAt(breach) : new Date().toISOString()) },
    { name: "case", label: "WATCHTOWER case", type: "select", value: breach?.case_id ? String(breach.case_id) : "", options: caseOptions(breach) }
  ];

  function fields(breach) {
    const { priority, notices, details } = assessment(breach?.notes);
    const current = priorities().find((row) => row.label === priority);
    const [first, ...relays] = codexOptions(getCodex(), "relay").filter(({ value }) => !value || value === breach?.relay || getCodex().entry("relay", value).breach);
    const roster = [...agents, ...(breach?.agents ?? []).filter((entry) => !agents.some(({ user_id: id }) => id === entry.user_id))];
    return [
      { name: "relay", label: "Relay", type: "select", value: breach?.relay ?? "", options: [first, ...relays], required: true },
      { name: "outcome", label: "Outcome", type: "select", value: breach?.outcome, options: getCodes().list("breach", breach?.outcome) },
      { name: "hostiles", label: "Hostile runners (0–99)", type: "number", inputMode: "numeric", min: 0, max: 99, step: 1, required: true, value: breach?.hostiles ?? "" },
      { name: "agents", label: "Responding agents", required: true, type: "checkboxes", value: breach?.agents.map(({ user_id: id }) => id) ?? [getUserId()], options: roster.map(({ user_id: value, agent_name: name }) => ({ value, label: agentLabel(name) })) },
      ...linkFields(breach),
      { name: "priority", label: "Priority", type: "select", required: true, value: current?.value ?? (breach ? "" : ROUTINE), options: [...(breach && !current ? [{ value: "", label: priority ? `Reassess: ${priority}` : "Assess priority" }] : []), ...getCodes().list("breach_priority", current?.value)] },
      { name: "notices", label: "Who was told, and when", maxLength: 400, wide: true, value: notices },
      noteField("Incident notes", { value: details, required: true })
    ];
  }

  const save = (breach) => ({ relay, outcome: code, hostiles, agents: chosen, text: notes, priority, notices, occurred, case: caseId }) => write("watchtower_breach_save", {
    p_id: breach?.id ?? null, p_relay: relay, p_outcome: code, p_agents: chosen, p_notes: breachNotes(getCodes().get("breach_priority", priority), priority === ROUTINE && !assessment(breach?.notes).notices ? "" : notices, notes), p_seen: breach?.updated_at ?? null, p_hostiles: Number(hostiles),
    p_occurred: fromWorldInputKeeping(occurred, breach && openedAt(breach)), p_case: caseId ? Number(caseId) : null
  });

  function openBreach(breach) {
    const kept = Boolean(assessment(breach?.notes).notices);
    const form = dialog.form({ submitLabel: breach ? "Save breach" : "Record breach", note: [text("wellhouse.blackwall.record"), text("wellhouse.blackwall.incident"), text("wellhouse.blackwall.details")].filter(Boolean).join(" "), fields: fields(breach), onChange: ({ priority }, el) => showField(el, "notices", kept || ![ROUTINE, ""].includes(priority)), run: save(breach) });
    if (!breach || !can("watchtower.control")) return dialog.open({ kicker, title: breach ? breachCode(breach) : "Record breach", blocks: [form] });
    dialog.open({
      kicker,
      title: breachCode(breach),
      blocks: [editTabs("breach", "Breach", form, dialog.form(removalForm("breach", "the breach log", () => write("watchtower_breach_remove", { p_id: breach.id }))))]
    });
  }

  function breachRow(breach) {
    const { label, tone } = outcome(breach.outcome);
    return compose("tr", "",
      logTimeCell(openedAt(breach), tone),
      cell(canEdit(breach) ? linkButton(breachCode(breach), `Edit ${breachCode(breach)}`, () => openBreach(breach)) : breachCode(breach), "ledger-fit"),
      cell(tag({ label, tone }), "ledger-fit"),
      cell(breach.relay),
      cell(breach.hostiles == null ? "—" : formatCount(breach.hostiles), "ledger-count ledger-mid"),
      cell(formatList(agentNames(breach)) || "—"),
      cell(compose("div", "", breach.case_code && linkButton(breach.case_code, `Open ${breach.case_code}`, () => openCase(breach.case_id)), prose(breach.notes))),
      cell(agentLabel(breach.recorder_name), "ledger-fit")
    );
  }

  function render() {
    const matches = textMatcher(searchEl.value);
    const shown = breaches.filter((breach) => (!viewEl.value || breach.outcome === viewEl.value) && matches([breach.relay, breach.notes, breachCode(breach), outcome(breach.outcome).label, breach.recorder_name, breach.case_code, ...agentNames(breach)]));
    countStrip([["Breaches", shown.length], ["Hostile runners", sumOf(shown, (breach) => breach.hostiles ?? 0)], ["Agents on the wall", sumOf(shown, (breach) => breach.agents.length)],...getCodes().list("breach").map(({ value, label }) => [label, shown.filter((breach) => breach.outcome === value).length])], part(rootEl, "stats"));
    fillDays(tableEl, shown, (day) => day.map(breachRow), noneShown("breaches", breaches.length, notice), ["breach", "breaches"], openedAt);
  }

  part(rootEl, "add").addEventListener("click", () => openBreach());
  for (const control of [searchEl, viewEl]) control.addEventListener("input", render);

  return {
    setData(rows, roster) {
      breaches = rows;
      agents = roster;
      notice = "";
      setOptions(viewEl, [{ value: "", label: "All outcomes" }, ...getCodes().list("breach", rows.map((breach) => breach.outcome))]);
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
