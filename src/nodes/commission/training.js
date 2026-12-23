import { button, cell, compose, countStrip, fillDays, kickerOf, linkButton, logTimeCell, part, portion, writeTo } from "../../ui/dom.js";
import { editTabs } from "../../ui/dialog.js";
import { setOptions } from "../../ui/fields.js";
import { attempt, removalForm } from "../../ui/forms.js";
import { prose } from "../../ui/markdown.js";
import { fromWorldInputKeeping, toWorldInput, weekLater } from "../../rules/dates.js";
import { agentLabel, choices, formatList, noneShown, plural, sumOf } from "../../rules/format.js";
import { classificationField, reclassifyTab } from "../../ui/classification.js";

const LOADING = "Loading the training schedule…";
const VIEWS = choices([["upcoming", "Upcoming shifts"], ["past", "Past shifts"]]);
const START_FIELD = { name: "starts", label: "Starts (Pacific)", type: "datetime-local", required: true };
const endOf = (shift) => Date.parse(shift.starts_at) + shift.minutes * 60_000;
const lengthOf = (minutes) => minutes % 60 ? `${minutes} min` : plural(minutes / 60, "hour");

export function createTraining({ rootEl, dialog, can, getAccess, write }) {
  const viewEl = part(rootEl, "view");
  const addEl = part(rootEl, "add");
  const tableEl = part(rootEl, "list");
  const kicker = kickerOf(rootEl);
  const say = writeTo(part(rootEl, "status"));
  let shifts = [];
  let notice = LOADING;

  const signedUp = (shift) => shift.attendees.some(({ user_id: id }) => id === getAccess().userId);

  const fields = (shift) => [
    { name: "topic", label: "Training", maxLength: 120, value: shift?.topic ?? "", required: true, wide: true },
    shift ? { ...START_FIELD, value: toWorldInput(shift.starts_at) } : { name: "dates", label: "Shifts", type: "rows", addLabel: "Add a week later", required: true, columns: [START_FIELD], defaults: ({ starts }) => ({ starts: weekLater(starts) }) },
    { name: "minutes", label: "Length in minutes (15–480)", type: "number", inputMode: "numeric", min: 15, max: 480, step: 15, value: shift?.minutes ?? 60, required: true },
    ...(shift ? [] : [classificationField(getAccess(), "shifts")]),
    { name: "details", label: "Details", type: "textarea", rows: 4, maxLength: 1000, value: shift?.details ?? "", rich: true }
  ];

  const save = (shift) => ({ topic, starts, dates = [{ starts }], minutes, classification = shift?.classification, details }) => write("commission_shift_save", dates.map((date) => ({ p_id: shift?.id ?? null, p_topic: topic, p_details: details, p_readers: classification, p_starts: fromWorldInputKeeping(date.starts, shift?.starts_at), p_minutes: Number(minutes), p_seen: shift?.updated_at ?? null })));
  const shiftForm = (shift) => dialog.form({ submitLabel: shift ? "Save shift" : "Schedule shift", fields: fields(shift), run: save(shift) });

  function openShift(shift) {
    if (!shift) return dialog.open({ kicker, title: "Schedule shift", blocks: [shiftForm()] });
    dialog.open({
      kicker,
      title: shift.topic,
      blocks: [editTabs("shift", "Shift", shiftForm(shift), dialog.form(removalForm("shift", "the training schedule", () => write("commission_shift_remove", { p_id: shift.id, p_seen: shift.updated_at }))), "Remove", [reclassifyTab(dialog, getAccess(), "shifts", shift, write)])]
    });
  }

  function signUp(shift) {
    const joined = signedUp(shift);
    const node = button(joined ? "Withdraw" : "Sign up", async () => {
      const done = await attempt([node], say, joined ? "Withdrawing…" : "Signing up…", joined ? "Could not withdraw." : "Could not sign up.", () => write("commission_shift_join", { p_id: shift.id, p_join: !joined }));
      if (done) say(done.result ?? `${joined ? "Withdrawn from" : "Signed up for"} ${shift.topic}.`);
    });
    return node;
  }

  function shiftRow(shift) {
    const names = formatList(shift.attendees.map(({ agent_name: name }) => agentLabel(name)));
    const topic = can("ncpd.manage") ? linkButton(shift.topic, `Edit ${shift.topic}`, () => openShift(shift)) : shift.topic;
    return compose("tr", "",
      logTimeCell(shift.starts_at),
      cell(portion(topic, getAccess().classification(shift.classification), getAccess().classification(getAccess().classified.shifts?.default))),
      cell(lengthOf(shift.minutes), "ledger-fit"),
      cell(agentLabel(shift.supervisor_name), "ledger-fit"),
      cell(compose("span", "", names || "—", ...(can("ncpd.train") && endOf(shift) > Date.now() ? [" ", signUp(shift)] : []))),
      cell(prose(shift.details), "ledger-note")
    );
  }

  function render() {
    addEl.hidden = !can("ncpd.manage");
    const past = viewEl.value === "past";
    const shown = shifts.filter((shift) => (endOf(shift) <= Date.now()) === past).sort((a, b) => (past ? -1 : 1) * (Date.parse(a.starts_at) - Date.parse(b.starts_at)));
    countStrip([["Shifts", shown.length], ["Sign-ups", sumOf(shown, (shift) => shift.attendees.length)], ...(can("ncpd.train") ? [["Your shifts", shown.filter(signedUp).length]] : [])], part(rootEl, "stats"));
    fillDays(tableEl, shown, (day) => day.map(shiftRow), noneShown(past ? "past shifts" : "upcoming shifts", shifts.length, notice), ["shift"], (shift) => shift.starts_at);
  }

  setOptions(viewEl, VIEWS);
  addEl.addEventListener("click", () => openShift());
  viewEl.addEventListener("input", render);

  return {
    render,
    setData(rows) {
      shifts = rows;
      notice = "";
      render();
    },
    reset() {
      shifts = [];
      notice = LOADING;
      viewEl.value = VIEWS[0].value;
      say("");
      render();
    }
  };
}
