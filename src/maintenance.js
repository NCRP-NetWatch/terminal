import { part, toned } from "./ui/dom.js";
import { getWorldDateLabel, getWorldDateTimeLabel, getWorldTimeLabel } from "./rules/dates.js";

export function createMaintenance({ screenEl, stripEl, buttonEl, dialog, rpc }) {
  let since = null;
  let locked = false;

  function update(startedAt, controls) {
    since = startedAt ?? null;
    locked = Boolean(since) && !controls;
    buttonEl.hidden = !controls;
    buttonEl.ariaPressed = String(Boolean(since));
    toned(buttonEl, since && "warning");
    stripEl.hidden = !since || locked;
    if (since) {
      part(stripEl, "since").textContent = `As of ${getWorldDateTimeLabel(since)}`;
      part(screenEl, "time").textContent = getWorldTimeLabel(since);
      part(screenEl, "date").textContent = getWorldDateLabel(since);
    }
    if (locked && !screenEl.open) screenEl.showModal();
    if (!locked && screenEl.open) screenEl.close();
    return locked;
  }

  function open() {
    const active = Boolean(since);
    dialog.open({ kicker: "NCFO // TERMINAL", title: "Maintenance mode", blocks: [dialog.form({
      submitLabel: active ? "End maintenance" : "Begin maintenance",
      note: active ? "Reopen the Terminal to everyone?" : "Close the Terminal to everyone except you? Every other user is shown a maintenance notice, and no change of theirs is saved until you end it. Work already open stays on their screen.",
      fields: [],
      run: async () => { update(await rpc("maintenance_set", { p_active: !active }), true); }
    })] });
  }

  screenEl.addEventListener("close", () => { if (locked) screenEl.showModal(); });
  for (const controlEl of [buttonEl, part(stripEl, "control")]) controlEl.addEventListener("click", open);

  return { update, get locked() { return locked; } };
}
