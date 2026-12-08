import { cell, compose, element, statusCell } from "./dom.js";
import { getWorldDateTimePresentation } from "../rules/dates.js";

const STATUS_TONES = { PENDING: "warning", APPROVED: "case", REJECTED: "danger", WITHDRAWN: "neutral" };

export const isPending = ({ status }) => status === "PENDING";
export const submittedCell = ({ submitted_at: submittedAt }) => cell(getWorldDateTimePresentation(submittedAt)?.label ?? "Unknown date");

export function reviewCell(reason, reviewer, note) {
  const node = cell(reason ?? "");
  if (reviewer || note) node.append(element("small", "", `${reviewer ? `Reviewed by ${reviewer}` : "Review"}${note ? `: ${note}` : ""}`));
  return node;
}

export function decisionCell(status, ...actions) {
  const node = statusCell(status, STATUS_TONES[status]);
  if (actions.length) node.append(compose("div", "button-row", ...actions));
  return node;
}
