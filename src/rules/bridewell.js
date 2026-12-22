import { olderThan } from "./dates.js";
import { recordCode } from "./format.js";

export const arrestCode = (id) => recordCode("ARR", id);
export const missionCode = (id) => recordCode("MSN", id);
export const wantedCode = (id) => recordCode("WNT", id);
export const ACTIVE = "ACTIVE";
const WANTED_REVIEW_DAYS = 30;
export const reviewLapsed = (entry) => entry.status === ACTIVE && olderThan(entry.updated_at, WANTED_REVIEW_DAYS);
export const MISSION_ENDS = Object.freeze(["COMPLETE", "ABORTED"]);
export const arrestKey = (arrest) => `${arrest.target_id}|${arrest.trace_at}`;
export const sanctionReason = (text) => String(text ?? "").replace(/^Sanction: [^(]*\(trace \d+\)\.\s*/, "");
