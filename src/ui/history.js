import { agentLabel } from "../rules/format.js";

export const AUTOMATED = "Automated or database";
export const authorOf = (entry) => entry.manual ? AUTOMATED : agentLabel(entry.actor);
export const historyNote = (entry) => ({ title: `${entry.area} · ${entry.action}`, text: entry.changes ?? entry.subject, addedAt: entry.at, author: authorOf(entry), meta: entry.reason });

export const createHistory = (rpc) => async (entity, record) => {
  const rows = await rpc("record_history", { p_entity: entity, p_record: String(record) }).catch(() => []);
  return rows.length ? { type: "notes", area: "main", heading: "History", notes: rows.map(historyNote) } : null;
};
