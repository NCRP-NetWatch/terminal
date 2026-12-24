import { button, codedPick, compose, element, sheetHead, tag } from "./dom.js";
import { getWorldDateLabel } from "../rules/dates.js";
import { TRANSFERRED } from "../rules/cases.js";

export const transferredEntry = (row) => codedPick({ title: TRANSFERRED, detail: `Closed ${getWorldDateLabel(row.at)}`, code: row.code, tone: "neutral" });

export const transferredSheet = (row, openCase) => [
  sheetHead(row.code, TRANSFERRED, compose("div", "tag-list", tag({ label: "Closed", tone: "neutral" }))),
  element("p", "form-note", `Closed ${getWorldDateLabel(row.at)}.`),
  ...(row.case ? [compose("div", "button-row", button("Open the case", () => openCase(row.case)))] : [])
];
