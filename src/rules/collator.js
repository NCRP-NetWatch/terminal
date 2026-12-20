import { daysUntil } from "./dates.js";
import { codedTitle, recordCode } from "./format.js";

export const agreementCode = (id) => recordCode("AGR", id);
export const agreementTitle = (row) => codedTitle(row, agreementCode(row.id));
export const CLOSED_STANDINGS = Object.freeze(["ENDED"]);
export const IN_FORCE = "IN_FORCE";
const REVIEW_NOTICE = 7;
export const reviewDue = (agreement, now = Date.now()) => Boolean(agreement.review_on) && !CLOSED_STANDINGS.includes(agreement.status) && daysUntil(agreement.review_on, now) <= REVIEW_NOTICE;
