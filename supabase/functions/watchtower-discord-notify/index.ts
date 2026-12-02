import { getWorldDateTimePresentation } from "../../../src/rules/dates.js";
import { plural } from "../../../src/rules/format.js";
import { MAX_TRACE_BATCH, describeSanction } from "../../../src/rules/watchtower.js";
import { FIELDS_PER_EMBED, chunkFieldEmbeds, continuedTitle, escapeDiscordText, postDiscordEmbeds } from "../_shared/discord.js";
import { jsonResponse, readJson } from "../_shared/http.js";

type TraceSubmission = {
  target_name: string;
  affiliation: string | null;
  status: string | null;
  trace_count: number;
  note: string | null;
  sanction?: "WARNING" | "FINE" | "ARREST" | null;
  fine_amount?: number | null;
  arrest_minutes?: number | null;
  recorded_by: string;
  agent_name: string | null;
};

type TraceBatchPayload = {
  submitted_at: string;
  records: TraceSubmission[];
};

const MAX_EMBED_TEXT = 5600;
const TITLE = "WATCHTOWER // TRACE BATCH";
const CONTINUED_TITLE = continuedTitle(TITLE);
const DIVIDER = "────────────────────────";
const FIXED_VALUE_LENGTH = "S: \nA: ".length + `\n${DIVIDER}`.length;

function buildEmbeds(records: TraceSubmission[], agentName: string, submittedAt: string) {
  const worldDateTime = getWorldDateTimePresentation(submittedAt);
  const dateLabel = worldDateTime ? ` · ${worldDateTime.label}` : "";
  const description = `${escapeDiscordText(agentName, 80, true)} submitted ${plural(records.length, "trace")}${dateLabel}.`;

  const fieldNames = records.map((record, index) => `#${index + 1} ${escapeDiscordText(record.target_name, 220, true)}`);
  const fixedTextSize = TITLE.length + description.length
    + (records.length > FIELDS_PER_EMBED ? CONTINUED_TITLE.length : 0)
    + fieldNames.reduce((total, value) => total + value.length, 0)
    + records.length * (FIXED_VALUE_LENGTH + 4);
  const perRecordBudget = Math.max(1, Math.floor((MAX_EMBED_TEXT - fixedTextSize) / records.length));

  const fields = records.map((record, index) => {
    const hasNote = Boolean(String(record.note ?? "").trim());
    const sanction = record.sanction ? describeSanction(record.sanction, { amount: record.fine_amount, minutes: record.arrest_minutes }) : "";
    const fixedValue = FIXED_VALUE_LENGTH + (hasNote ? "\nN: ".length : 0) + (sanction ? `\nX: ${sanction}`.length : 0);
    const detailsBudget = Math.max(0, perRecordBudget - fixedValue);
    const status = escapeDiscordText(record.status, Math.min(40, Math.floor(detailsBudget * 0.3)), true);
    const affiliation = escapeDiscordText(record.affiliation, Math.min(60, Math.floor((detailsBudget - status.length) * 0.45)), true);
    const note = hasNote ? escapeDiscordText(record.note, Math.max(0, detailsBudget - status.length - affiliation.length), true) : "";
    const value = [
      `S: ${status}`,
      `A: ${affiliation}`,
      ...(sanction ? [`X: ${sanction}`] : []),
      ...(note ? [`N: ${note}`] : []),
      DIVIDER
    ].join("\n").slice(0, Math.min(perRecordBudget, 1024));
    return { name: fieldNames[index].slice(0, 256), value, inline: false };
  });

  return chunkFieldEmbeds({ title: TITLE, description, fields });
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const expectedSecret = Deno.env.get("WATCHTOWER_NOTIFY_SECRET");
  const suppliedSecret = request.headers.get("x-watchtower-notify-secret");
  if (!expectedSecret || !suppliedSecret || suppliedSecret !== expectedSecret) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  const discordWebhookUrl = Deno.env.get("DISCORD_WEBHOOK_URL");
  if (!discordWebhookUrl) return jsonResponse({ error: "Trace notification is not configured" }, 500);

  const payload: TraceBatchPayload | undefined = await readJson(request);
  if (payload === undefined) return jsonResponse({ error: "Invalid JSON payload" }, 400);

  if (!payload || !Array.isArray(payload.records) || payload.records.length < 1 || payload.records.length > MAX_TRACE_BATCH) {
    return jsonResponse({ error: `Expected between 1 and ${MAX_TRACE_BATCH} trace records` }, 400);
  }
  if (payload.records.some((record) => !record || typeof record !== "object")) {
    return jsonResponse({ error: "Trace records are malformed" }, 400);
  }

  const submitterIds = new Set(payload.records.map((record) => record.recorded_by));
  if (submitterIds.size !== 1 || payload.records.some((record) => !String(record.target_name ?? "").trim())) {
    return jsonResponse({ error: "Batch has invalid or mixed submitters" }, 400);
  }

  const agentNames = [...new Set(payload.records.map((record) => String(record.agent_name ?? "").trim()).filter(Boolean))];
  const agentName = agentNames.length === 1 ? agentNames[0] : "Unknown agent";
  const embeds = buildEmbeds(payload.records, agentName, String(payload.submitted_at ?? ""));

  try {
    if (!await postDiscordEmbeds(discordWebhookUrl, embeds)) {
      return jsonResponse({ error: "Discord did not accept the notification" }, 502);
    }
  } catch (error) {
    console.error("Trace Discord notification failed", error);
    return jsonResponse({ error: "Could not send the trace notification" }, 502);
  }

  return jsonResponse({ sent: true, count: payload.records.length }, 200);
});
