import { daysUntil } from "./dates.js";
import { codedTitle, recordCode } from "./format.js";

export const agreementCode = (id) => recordCode("AGR", id);
export const agreementTitle = (row) => codedTitle(row, agreementCode(row.id));
export const CLOSED_STANDINGS = Object.freeze(["ENDED"]);
export const IN_FORCE = "IN_FORCE";
const REVIEW_NOTICE = 7;
export const reviewDue = (agreement, now = Date.now()) => Boolean(agreement.review_on) && !CLOSED_STANDINGS.includes(agreement.status) && daysUntil(agreement.review_on, now) <= REVIEW_NOTICE;

export function relationships(agreements, records) {
  const reports = Map.groupBy(records.filter((row) => row.workflow === "agreement"), (row) => String(row.origin));
  // Group only the caller's visible agreements. Never infer a link from a shared contact.
  const parties = Map.groupBy(agreements, (row) => row.party.trim().replace(/\s+/g, " ").toLowerCase());
  return Array.from(parties, ([key, rows]) => {
    const events = [];
    const contacts = new Set();
    const leads = new Set();
    for (const row of rows) {
      if (row.contact) contacts.add(row.contact);
      if (row.lead_name) leads.add(row.lead_name);
      for (const note of row.notes ?? []) {
        if (note.kind !== "EDIT") events.push({ row, note, at: note.addedAt });
      }
      for (const letter of row.letters ?? []) events.push({ row, letter, at: letter.created_at });
      for (const report of reports.get(String(row.id)) ?? []) events.push({ row, report, at: report.created_at });
    }
    events.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    return { key, name: rows[0].party, rows, contacts: [...contacts], leads: [...leads], events,
      due: rows.filter((row) => reviewDue(row)), active: rows.filter((row) => !CLOSED_STANDINGS.includes(row.status)) };
  });
}
