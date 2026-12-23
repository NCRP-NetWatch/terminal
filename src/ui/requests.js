import { cell, compose, element, statusCell } from "./dom.js";
import { createControl } from "./fields.js";
import { attempt } from "./forms.js";
import { RELOAD_FAILED, reloadIfRefused, reloaded } from "../db.js";
import { getWorldDateTimePresentation } from "../rules/dates.js";

const STATUS_TONES = { PENDING: "warning", APPROVED: "case", REJECTED: "danger", WITHDRAWN: "neutral" };

export const isPending = ({ status }) => status === "PENDING";
export const submittedCell = ({ submitted_at: submittedAt }) => cell(getWorldDateTimePresentation(submittedAt)?.label ?? "Unknown date");
export const reviewNote = (placeholder, label) => createControl({ name: "review_note", maxLength: 500, placeholder }, { label });

export function reviewCell(reason, reviewer, note, control) {
  const node = cell(reason ?? "");
  if (reviewer || note) node.append(element("small", "", `${reviewer ? `Reviewed by ${reviewer}` : "Review"}${note ? `: ${note}` : ""}`));
  if (control) node.append(control);
  return node;
}

export function decisionCell(status, ...actions) {
  const node = statusCell(status, STATUS_TONES[status]);
  if (actions.length) node.append(compose("div", "button-row", ...actions));
  return node;
}

export async function decide(control, { say, reload, verb: [present, infinitive], call, done }) {
  if (!await attempt([control], say, `${present} the request…`, `Could not ${infinitive} the request.`, () => call().catch(reloadIfRefused(reload)))) return;
  say(await reloaded(reload) ? done : RELOAD_FAILED);
}
