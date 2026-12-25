import { button, codedPick, compose, element, recordHead, toned } from "./dom.js";
import { getWorldDateLabel } from "../rules/dates.js";
import { TRANSFERRED } from "../rules/cases.js";

export const transferredEntry = (row) => codedPick({ title: TRANSFERRED, detail: "Security notice", code: row.code, tone: "danger" });

export const transferredSheet = (row, text, openCase) => [
  toned(compose("section", "security-notice",
    recordHead({ icon: "commission", kicker: "INTERNAL AFFAIRS // SECURITY NOTICE", title: `${row.kind === "intel" ? "Record" : "Case"} ${row.code} was transferred to COMMISSION`, meta: `Closed ${getWorldDateLabel(row.at)}`, mark: { label: "Withheld", tone: "danger" } }),
    element("p", "", text("cases.transferred")),
    openCase && compose("div", "button-row", button("Open in COMMISSION", openCase))), "danger")
];
