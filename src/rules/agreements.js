import { daysUntil } from "./dates.js";
import { codedTitle, recordCode } from "./format.js";

export const agreementCode = (id) => recordCode("AGR", id);
export const agreementTitle = (row) => codedTitle(row, agreementCode(row.id));
const CLOSED_STANDINGS = ["ENDED"];
export const isActive = (agreement) => !CLOSED_STANDINGS.includes(agreement.status);
export const IN_FORCE = "IN_FORCE";
const PROTECTIVE = "PROTECTIVE";
export const isProtective = (agreement) => agreement?.kind === PROTECTIVE;
const REVIEW_NOTICE = 7;
export const reviewDue = (agreement) => Boolean(agreement.review_on) && isActive(agreement) && daysUntil(agreement.review_on) <= REVIEW_NOTICE;

function agreementActivity(rows, records) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const events = [];
  for (const row of rows) {
    for (const note of row.notes ?? []) {
      if (note.kind !== "EDIT") events.push({ row, note, at: note.details?.occurred || note.addedAt });
    }
    for (const letter of row.letters ?? []) events.push({ row, letter, at: letter.created_at });
  }
  for (const report of records) {
    const row = byId.get(report.agreement_id);
    if (row && report.workflow === "agreement") events.push({ row, report, at: report.created_at });
  }
  return events.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export const partyKey = (row) => row.party.trim().replace(/\s+/g, " ").toLowerCase();
export function relationships(agreements, records) {
  const activity = Map.groupBy(agreementActivity(agreements, records), ({ row }) => partyKey(row));
  const parties = Map.groupBy(agreements, partyKey);
  return Array.from(parties, ([key, rows]) => {
    const values = (field) => [...new Set(rows.map((row) => row[field]).filter(Boolean))];
    return { key, name: rows[0].party, rows, contacts: values("contact"), leads: values("lead_name"), events: activity.get(key) ?? [],
      due: rows.filter((row) => reviewDue(row)), active: rows.filter(isActive) };
  });
}
