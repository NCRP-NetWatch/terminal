import { getWorldDateTimePresentation } from "../../../src/rules/dates.js";
import { agentLabel, clipText, formatCents, personLabel, plural, recordCode } from "../../../src/rules/format.js";
import { getEntryLabel, getReferenceLabel } from "../../../src/rules/budget.js";
import { describeSanction } from "../../../src/rules/watchtower.js";
import { CASE_STATUS, memoCode } from "../../../src/rules/cases.js";
import { plainText } from "../../../src/rules/markdown.js";
import { describeShift, logChanges, logReason, mergeLog, withCount, withSerial } from "../../../src/rules/armory.js";
import { DISCORD_EMBED_COLOR, FIELDS_PER_EMBED, chunkFieldEmbeds, continuedTitle, escapeDiscordText as text } from "./discord.js";

const TRACE_TITLE = "WATCHTOWER // TRACE BATCH";
const MAX_TRACE_TEXT = 5600;
const DIVIDER = "────────────────────────";
const FIXED_VALUE_LENGTH = "S: \nA: ".length + `\n${DIVIDER}`.length;
const ACCESS = {
  RANK: { title: "RANK CHANGE", label: "Rank", empty: "Unassigned" },
  FLAGS: { title: "PERMISSION CHANGE", label: "Permissions", empty: "none" },
  NAME: { title: "NAME CHANGE", label: "Agent name", empty: "Unnamed agent" },
  TITLE: { title: "TITLE CHANGE", label: "Title", empty: "no title" },
  STATUS: { title: "STATUS CHANGE", label: "Status", empty: "Active" },
  POST: { title: "POST CHANGE", label: "Leadership post", empty: "no post" },
  NODE: { title: "NODE ASSIGNMENT", label: "Home NODE", empty: "Unsorted" },
  SUBNODE: { title: "SUBNODE ASSIGNMENT", label: "SUBNODE", empty: "None" }
};
const REQUESTED = { ENCUMBRANCE: "a hold", PURCHASE: "a paid purchase", ISSUE: "issue", REPAIR: "repair" };

const bold = (value, maxLength) => `**${text(value, maxLength)}**`;
const agent = (row) => text(agentLabel(row._by), 80);
const actor = (row) => `**${agent(row)}**`;
const embed = (title, description, extra) => ({ title, description, color: DISCORD_EMBED_COLOR, ...extra });
const field = (name, value) => ({ name: text(name, 200), value: clipText(value || "—", 1024) });
const stamp = (at) => {
  const date = getWorldDateTimePresentation(at);
  return date ? ` · ${date.label}` : "";
};
const batchEmbeds = (title, entries, summary, toField, at) => entries.length ? chunkFieldEmbeds({ title, description: `${agent(entries[0])} ${summary}${stamp(at)}.`, fields: entries.map(toField) }) : [];
const sanctionOf = (row) => row.sanction ? describeSanction(row.sanction, { amount: row.fine_amount, minutes: row.arrest_minutes }) : "";

function traceEmbeds(rows, at) {
  const records = rows.sort((a, b) => (a.batch_row ?? Infinity) - (b.batch_row ?? Infinity));
  if (!records.length) return [];
  const description = `${agent(records[0])} submitted ${plural(records.length, "trace")}${stamp(at)}.`;
  const fieldNames = records.map((record, index) => `#${index + 1} ${text(record.target_name, 220)}`);
  const fixedTextSize = TRACE_TITLE.length + description.length + (records.length > FIELDS_PER_EMBED ? continuedTitle(TRACE_TITLE).length : 0) + fieldNames.reduce((total, value) => total + value.length, 0);
  const perRecordBudget = Math.min(1024, Math.max(1, Math.floor((MAX_TRACE_TEXT - fixedTextSize) / records.length)));
  const fields = records.map((record, index) => {
    const hasNote = Boolean(String(record.note ?? "").trim());
    const sanction = sanctionOf(record);
    const route = record.relay ? `R: via ${text(record.relay, 60)}` : "";
    const detailsBudget = Math.max(0, perRecordBudget - FIXED_VALUE_LENGTH - (hasNote ? "\nN: ".length : 0) - (sanction ? `\nX: ${sanction}`.length : 0) - (route ? `\n${route}`.length : 0));
    const status = text(record.status, Math.min(40, Math.floor(detailsBudget * 0.3)));
    const affiliation = text(record.affiliation, Math.min(60, Math.floor((detailsBudget - status.length) * 0.45)));
    const note = hasNote ? text(plainText(record.note), Math.max(0, detailsBudget - status.length - affiliation.length)) : "";
    const value = [`S: ${status}`, `A: ${affiliation}`, ...(route ? [route] : []), ...(sanction ? [`X: ${sanction}`] : []), ...(note ? [`N: ${note}`] : []), DIVIDER].join("\n").slice(0, perRecordBudget);
    return { name: fieldNames[index], value };
  });
  return chunkFieldEmbeds({ title: TRACE_TITLE, description, fields });
}

const sanctionEmbed = (row, at) => embed("WATCHTOWER // SANCTION", `${actor(row)} recorded ${sanctionOf(row)} on ${bold(row.target_name, 100)} (trace ${row.trace})${stamp(at)}.`, { fields: [field("Reason", text(plainText(row.note), 1000))] });

const changeOf = (row) => ACCESS[row.action] ?? { title: "PERSONNEL CHANGE", label: row.action, empty: "—" };
const shift = (row) => `${bold(row.from || changeOf(row).empty)} → ${bold(row.to || changeOf(row).empty)}`;

function personnelEmbeds(rows, at) {
  const people = Map.groupBy(rows, (row) => row.target_id);
  return [...people.values()].map((changes) => {
    const [row] = changes;
    if (changes.length === 1 && row.action === "NAME" && !row.from && row.actor_id === row.target_id) return embed("COMMAND // ACCESS REQUEST", `${bold(row.to)} set their agent name and requested Terminal access${stamp(at)}.`);
    if (changes.length === 1) return embed(`COMMAND // ${changeOf(row).title}`, `${actor(row)} changed ${bold(personLabel(row.subject))}'s ${changeOf(row).label.toLowerCase()}: ${shift(row)}${stamp(at)}.`);
    return embed("COMMAND // PERSONNEL CHANGES", `${actor(row)} updated ${bold(personLabel(row.subject))}${stamp(at)}.`, { fields: changes.map((change) => field(changeOf(change).label, shift(change))) });
  });
}

function requestEmbed(title, row, subject, fields) {
  const requester = bold(agentLabel(row.requested_by_name), 80);
  if (row.status === "REJECTED") return embed(`${title} // REJECTED`, `${actor(row)} rejected the request from ${requester} for ${subject}.`, { fields: row.review_note ? [field("Review note", text(row.review_note, 500))] : [] });
  if (row.status === "WITHDRAWN") return embed(`${title} // WITHDRAWN`, `${requester} withdrew the request for ${subject}.`);
  return embed(title, `${requester} requested ${subject}.`, { fields });
}

const ledgerField = (reasonLength) => (entry) => ({
  name: `${text(entry.fund_code, 24)} // ${text(getEntryLabel(entry), 28)} // FY ${text(entry.fiscal_year, 8)}`,
  value: [
    `Amount: ${formatCents(entry.amount)}`,
    entry.division ? `NODE: ${text(entry.division, 70)}` : "",
    entry.object_code ? `OBJCODE: ${text(entry.object_code, 60)}` : "",
    entry.ref_id ? `${getReferenceLabel(entry.entry_type)}: ${text(entry.ref_id, 60)}` : "",
    entry.memo ? `Reason: ${text(entry.memo, reasonLength)}` : ""
  ].filter(Boolean).join("\n")
});

function budgetEmbeds(entries, at) {
  return batchEmbeds("COMMAND // BUDGET", entries, `posted ${plural(entries.length, "ledger entry", "ledger entries")}`, ledgerField(Math.min(150, Math.floor(2200 / entries.length))), at);
}

const depotField = (entry) => field(`${entry.action} · ${withSerial(withCount(entry.item_name, entry.units), entry.serials.join(", "))}`, [...logChanges(entry).map((change) => `${change.label}: ${describeShift(change)}`), ...(logReason(entry) ? [`Reason: ${logReason(entry)}`] : [])].map((line) => text(line, 300)).join("\n"));

function depotEmbeds(rows, at) {
  const entries = mergeLog(rows);
  return batchEmbeds("DEPOT // LOG", entries, `recorded ${plural(entries.length, "change")}`, depotField, at);
}

const isPublic = (doc) => doc?.classification === null && !doc.letterhead && !doc.agreement_id;
const DOCUMENT_EVENTS = { published: "PUBLISHED", updated: "UPDATED", withdrew: "WITHDRAWN" };

function documentEmbed(row) {
  const [before, after] = { insert: [null, row], update: [row._old, row], delete: [row, null] }[row._op];
  if (after ? !isPublic(after) : !isPublic(before)) return [];
  const verb = isPublic(before) ? (isPublic(after) ? "updated" : "withdrew") : "published";
  const visible = isPublic(after) ? after : before;
  return [embed(`COLLATOR // DOCUMENT ${DOCUMENT_EVENTS[verb]}`, `${actor(row)} ${verb} ${bold(visible.title)}.`, isPublic(after) && after.description ? { fields: [field("Summary", text(after.description, 300))] } : {})];
}

const memoEmbed = (row, at) => embed(row.kind === "TIP" ? "COMMISSION // NCPD TIP" : "COMMISSION // MEMORANDUM", `${bold(memoCode(row.id))} filed${stamp(at)}.`, { fields: [field("Distribution", text(row.marking, 100)), field("Status", text(row.status_label, 80))] });

function caseEmbed(row, at) {
  const action = row.status === CASE_STATUS.REFERRED ? "REFERRED" : row.status === CASE_STATUS.CLOSED ? "CLOSED" : row.reassigned ? "LEAD CHANGED" : row.reopened ? "REOPENED" : "OPENED";
  const next = row.status === CASE_STATUS.REFERRED ? "Review the referral and confirm a lead." : "See Cases for the authorized record.";
  return embed(`WATCHTOWER // CASE ${action}`, `${row.code}${stamp(at)}. ${next}`);
}

const wantedEmbed = (row, at) => row.status === "ACTIVE"
  ? embed("BRIDEWELL // MOST WANTED", `${bold(row.target_name, 100)} placed on Most Wanted${stamp(at)}.`, { fields: [field("Priority", text(row.priority_label, 40))] })
  : embed("BRIDEWELL // MOST WANTED CLOSED", `${bold(row.target_name, 100)} removed from Most Wanted${stamp(at)}.`, { fields: [field("Outcome", text(row.outcome_label, 40))] });

const actingEmbed = (row, at) => embed(row.emergency ? "COMMAND // EMERGENCY ACTING COMMAND" : "COMMAND // ACTING APPOINTMENT",
  row.ended ? `${bold(personLabel(row.subject))} is no longer acting ${bold(row.title, 100)}${stamp(at)}.` : `${bold(personLabel(row.subject))} is acting ${bold(row.title, 100)}${stamp(at)}.`);

const breachEmbed = (row, at) => embed("WELLHOUSE // BREACH", `${bold(recordCode("BR", row.id))} recorded${stamp(at)}.`, { fields: [field("Relay", text(row.relay, 100)), field("Breached", getWorldDateTimePresentation(row.occurred_at)?.label), field("Outcome", text(row.outcome_label, 80)), field("Hostile runners", String(row.hostiles ?? ""))] });

const RECORD_KINDS = ["mission", "arrest", "evidence", "agreement", "delegation", "organization", "shift", "announcement", "maintenance", "record"];
function recordEmbed(row, at) {
  const fields = [...Object.entries(row.fields ?? {}).map(([name, value]) => field(name, text(value, 200))), ...Object.entries(row.times ?? {}).map(([name, value]) => field(name, getWorldDateTimePresentation(value)?.label))];
  return embed(text(row.title, 200), `${bold(row.name, 150)} ${text(row.did, 100)}${stamp(at)}. ${text(row.next, 200)}`, fields.length ? { fields } : {});
}

const each = (build) => (rows, at) => rows.map((row) => build(row, at));
const BUILDERS = new Map([
  ["trace", traceEmbeds],
  ["sanction", each(sanctionEmbed)],
  ["agent", personnelEmbeds],
  ["acting", each(actingEmbed)],
  ["wanted", each(wantedEmbed)],
  ["budget", budgetEmbeds],
  ["budget_request", each((row) => requestEmbed("COMMAND // BUDGET REQUEST", row, `${REQUESTED[row.entry_type]} of ${formatCents(row.amount)} from fund ${bold(row.fund_code, 40)}`, [ledgerField(500)({ ...row, ref_id: row.purchase_id })]))],
  ["item", depotEmbeds],
  ["depot_request", each((row) => requestEmbed("DEPOT // REQUEST", row, `${REQUESTED[row.kind]} of ${bold(withSerial(row.item_name, row.item_serial), 120)}`, [field("Reason", text(row.reason, 500))]))],
  ["document", (rows) => rows.flatMap(documentEmbed)],
  ["memo", each(memoEmbed)],
  ["case", each(caseEmbed)],
  ["breach", each(breachEmbed)],
  ...RECORD_KINDS.map((kind) => [kind, each(recordEmbed)])
]);

export function groupDeliveries(rows) {
  const groups = Map.groupBy(rows, (row) => `${row.kind}:${row.batch}`);
  return [...groups.values()].map((group) => ({ kind: group[0].kind, at: group[0].created_at, ids: group.map((row) => row.id), events: group.map((row) => row.event) }));
}

export function buildEmbeds({ kind, at, events }) {
  if (!BUILDERS.has(kind)) throw new TypeError("Unknown notification event");
  return BUILDERS.get(kind)(events, at);
}
