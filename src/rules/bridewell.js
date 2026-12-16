import { recordCode } from "./format.js";

export const arrestCode = (id) => recordCode("ARR", id);
export const missionCode = (id) => recordCode("MSN", id);
export const wantedCode = (id) => recordCode("WNT", id);
export const ACTIVE = "ACTIVE";
export const MISSION_ENDS = Object.freeze(["COMPLETE", "ABORTED"]);
const REPORT_WINDOW = 7 * 86_400_000;
export const arrestKey = (arrest) => `${arrest.target_id}|${arrest.trace_at}`;
export const reportDue = (arrest, now = Date.now()) => !arrest.report && !(Date.parse(arrest.trace_at) < Date.parse(arrest.reports_since)) && now - Date.parse(arrest.trace_at) <= REPORT_WINDOW;
export const sanctionReason = (text) => String(text ?? "").replace(/^Sanction: [^(]*\(trace \d+\)\.\s*/, "");
export const namesFrom = (value) => [...new Set(String(value ?? "").split(/[\n,]/).map((name) => name.trim()).filter(Boolean))];
