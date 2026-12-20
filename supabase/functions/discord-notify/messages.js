import { getWorldDateTimePresentation } from "../../../src/rules/dates.js";
import { agentLabel, clipText, formatCents, personLabel, plural } from "../../../src/rules/format.js";
import { getEntryLabel, getReferenceLabel, ledgerMemo } from "../../../src/rules/budget.js";
import { describeSanction } from "../../../src/rules/watchtower.js";
import { memoCode } from "../../../src/rules/cases.js";
import { plainText } from "../../../src/rules/markdown.js";
import { describeShift, logChanges, logReason, mergeLog, withCount, withSerial } from "../../../src/rules/armory.js";
import { DISCORD_EMBED_COLOR, FIELDS_PER_EMBED, chunkFieldEmbeds, continuedTitle, escapeDiscordText as text } from "./discord.js";

const TRACE_TITLE = "WATCHTOWER // TRACE BATCH";
const MAX_TRACE_TEXT = 5600;
const DIVIDER = "────────────────────────";
const FIXED_VALUE_LENGTH = "S: \nA: ".length + `\n${DIVIDER}`.length;
const ACCESS = {
  RANK: { title: "COMMAND // RANK CHANGE", noun: "", empty: "Unassigned" },
  FLAGS: { title: "COMMAND // FLAG CHANGE", noun: "'s flags", empty: "no flags" },
  NAME: { title: "COMMAND // NAME CHANGE", noun: "", empty: "Unnamed agent" },
  TITLE: { title: "COMMAND // TITLE CHANGE", noun: "'s title", empty: "no title" },
  STATUS: { title: "COMMAND // STATUS CHANGE", noun: "'s status", empty: "Active" },
  POST: { title: "COMMAND // POST CHANGE", noun: "'s leadership post", empty: "no post" }
};
const REQUESTED = { ENCUMBRANCE: "a hold", PURCHASE: "a paid purchase", ISSUE: "issue", REPAIR: "repair" };

const bold = (value, maxLength) => `**${text(value, maxLength)}**`;
const agent = (row) => text(agentLabel(row._by), 80);
const actor = (row) => `**${agent(row)}**`;
const embed = (title, description, extra) => ({ title, description, color: DISCORD_EMBED_COLOR, ...extra });
const field = (name, value) => ({ name: text(name, 200), value: clipText(value || "—", 1024) });
const ofTable = (rows, table) => rows.filter((row) => row._table === table);
const stamp = (at) => {
  const date = getWorldDateTimePresentation(at);
  return date ? ` · ${date.label}` : "";
};
const batchEmbeds = (title, entries, summary, toField, at) => entries.length ? chunkFieldEmbeds({ title, description: `${agent(entries[0])} ${summary}${stamp(at)}.`, fields: entries.map(toField) }) : [];
const sanctionOf = (row) => row.sanction ? describeSanction(row.sanction, { amount: row.fine_amount, minutes: row.arrest_minutes }) : "";

function traceEmbeds(rows, at) {
  const records = ofTable(rows, "watchtower_trace_submissions").sort((a, b) => (a.batch_row ?? Infinity) - (b.batch_row ?? Infinity));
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

function accessEmbed(row) {
  const change = ACCESS[row.change];
  const value = (entry) => bold(entry || change.empty);
  if (row.change === "NAME" && !row.old_value && row.actor_id === row.target_id) return embed("COMMAND // ACCESS REQUEST", `${value(row.new_value)} set their agent name and requested Terminal access.`);
  return embed(change.title, row.change === "NAME" ? `${actor(row)} renamed ${value(row.old_value)} to ${value(row.new_value)}.` : `${actor(row)} changed ${bold(personLabel(row.target_id_name))}${change.noun} from ${value(row.old_value)} to ${value(row.new_value)}.`);
}

function requestEmbed(title, row, subject, fields) {
  const requester = bold(agentLabel(row.requested_by_name), 80);
  if (row.status === "REJECTED") return embed(`${title} // REJECTED`, `${actor(row)} rejected the request from ${requester} for ${subject}.`, { fields: row.review_note ? [field("Review note", text(row.review_note, 500))] : [] });
  if (row.status === "WITHDRAWN") return embed(`${title} // WITHDRAWN`, `${requester} withdrew the request for ${subject}.`);
  return embed(title, `${requester} requested ${subject}.`, { fields });
}

const ledgerField = (reasonLength) => (entry) => {
  const memo = ledgerMemo(entry);
  return {
    name: `${text(entry.fund_code, 24)} // ${text(getEntryLabel(entry), 28)} // FY ${text(entry.fiscal_year, 8)}`,
    value: [
      `Amount: ${formatCents(entry.amount)}`,
      entry.division ? `NODE: ${text(entry.division, 70)}` : "",
      entry.object_code ? `OBJCODE: ${text(entry.object_code, 60)}` : "",
      entry.ref_id ? `${getReferenceLabel(entry.entry_type)}: ${text(entry.ref_id, 60)}` : "",
      memo ? `Reason: ${text(memo, reasonLength)}` : ""
    ].filter(Boolean).join("\n")
  };
};

function budgetEmbeds(rows, at) {
  const entries = ofTable(rows, "command_budget_ledger");
  return [
    ...batchEmbeds("COMMAND // BUDGET", entries, `posted ${plural(entries.length, "ledger entry", "ledger entries")}`, ledgerField(Math.min(150, Math.floor(2200 / entries.length))), at),
    ...ofTable(rows, "command_budget_purchase_requests").map((row) => requestEmbed("COMMAND // BUDGET REQUEST", row, `${REQUESTED[row.entry_type]} of ${formatCents(row.amount)} from fund ${bold(row.fund_code, 40)}`, [ledgerField(500)({ ...row, ref_id: row.purchase_id })]))
  ];
}

const depotField = (entry) => field(`${entry.action} · ${withSerial(withCount(entry.item_name, entry.units), entry.serials.join(", "))}`, [...logChanges(entry).map((change) => `${change.label}: ${describeShift(change)}`), ...(logReason(entry) ? [`Reason: ${logReason(entry)}`] : [])].map((line) => text(line, 300)).join("\n"));

function depotEmbeds(rows, at) {
  const entries = mergeLog(ofTable(rows, "armory_log"));
  return [
    ...batchEmbeds("DEPOT // LOG", entries, `recorded ${plural(entries.length, "change")}`, depotField, at),
    ...ofTable(rows, "armory_requests").map((row) => requestEmbed("DEPOT // REQUEST", row, `${REQUESTED[row.kind]} of ${bold(withSerial(row.item_name, row.item_serial), 120)}`, [field("Reason", text(row.reason, 500))]))
  ];
}

const isPublic = (doc) => doc?.classification === null;
const DOCUMENT_EVENTS = { published: "PUBLISHED", updated: "UPDATED", withdrew: "WITHDRAWN" };

function documentEmbed(row) {
  const [before, after] = { insert: [null, row], update: [row._old, row], delete: [row, null] }[row._op];
  if (!isPublic(before) && !isPublic(after)) return [];
  const verb = isPublic(before) ? (isPublic(after) ? "updated" : "withdrew") : "published";
  const visible = isPublic(after) ? after : before;
  return [embed(`ACADEMY // DOCUMENT ${DOCUMENT_EVENTS[verb]}`, `${actor(row)} ${verb} ${bold(visible.title)}.`, isPublic(after) && after.description ? { fields: [field("Summary", text(after.description, 300))] } : {})];
}

const memoEmbed = (row, at) => embed(row.kind === "TIP" ? "CALLBOX // NCPD TIP" : "CALLBOX // MEMORANDUM", `${actor(row)} filed ${bold(`${memoCode(row.id)} ${row.subject}`, 160)}${stamp(at)}.`, { fields: [field("Distribution", text(row.marking, 100)), field("Status", text(row.status_label, 80))] });

const CHANNELS = {
  trace: (rows, at) => [...traceEmbeds(rows, at), ...ofTable(rows, "sanction").map((row) => sanctionEmbed(row, at))],
  access: (rows) => rows.map(accessEmbed),
  budget: budgetEmbeds,
  depot: depotEmbeds,
  schoolhouse: (rows) => rows.flatMap(documentEmbed),
  callbox: (rows, at) => rows.map((row) => memoEmbed(row, at))
};

export const buildEmbeds = (channel, rows, at) => CHANNELS[channel](rows, at);
