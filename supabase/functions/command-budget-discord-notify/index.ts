import { chunkFieldEmbeds, escapeDiscordText, postDiscordEmbeds } from "../_shared/discord.js";
import { isUuid, startCallerRequest } from "../_shared/http.js";
import { getWorldDateTimePresentation } from "../../../nodes/dates.js";
import { formatEddies, plural } from "../../../nodes/format.js";
import { getReferenceLabel } from "../../../nodes/command/budget-ledger.js";

type LedgerEntry = {
  id: string;
  fiscal_year: number;
  fund_code: string;
  division: string | null;
  object_code: string | null;
  ref_id: string | null;
  entry_type: string;
  amount: number;
  memo: string | null;
  recorded_by: string;
  created_at: string;
};

const MAX_ENTRIES = 30;

function money(value: unknown) {
  return Number.isFinite(Number(value)) ? formatEddies(value, { cents: true }) : "amount unavailable";
}

Deno.serve(async (request) => {
  const context = await startCallerRequest(request, "COMMAND_BUDGET_DISCORD_WEBHOOK_URL", "Budget notification is not configured");
  if (context.response) return context.response;
  const { payload, webhookUrl, respond, fetchAsCaller, getUser } = context;

  const ledgerIds = Array.isArray(payload?.ledger_ids)
    ? [...new Set(payload.ledger_ids.map((id: unknown) => String(id)))]
    : [];
  if (ledgerIds.length < 1 || ledgerIds.length > MAX_ENTRIES || !ledgerIds.every(isUuid)) {
    return respond({ error: `Expected between 1 and ${MAX_ENTRIES} valid ledger IDs` }, 400);
  }

  try {
    const user = await getUser();
    if (!user) return respond({ error: "Unauthorized" }, 401);

    const accessResponse = await fetchAsCaller("/rest/v1/rpc/my_access", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}"
    });
    if (!accessResponse.ok) throw new Error("Could not verify FINANCE access");
    const actor = await accessResponse.json();
    if (!actor?.capabilities?.includes("budget.manage")) {
      return respond({ error: "FINANCE access required" }, 403);
    }

    const ledgerQuery = new URLSearchParams({
      id: `in.(${ledgerIds.join(",")})`,
      recorded_by: `eq.${user.id}`,
      select: "id,fiscal_year,fund_code,division,object_code,ref_id,entry_type,amount,memo,recorded_by,created_at",
      order: "created_at.asc"
    });
    const ledgerResponse = await fetchAsCaller(`/rest/v1/command_budget_ledger?${ledgerQuery}`);
    if (!ledgerResponse.ok) {
      console.error("Could not verify posted budget entries", ledgerResponse.status);
      throw new Error("Could not verify the posted ledger entries");
    }
    const entries = await ledgerResponse.json() as LedgerEntry[];
    if (entries.length !== ledgerIds.length || entries.some((entry) => entry.recorded_by !== user.id)) {
      return respond({ error: "Posted ledger entries could not be confirmed" }, 409);
    }

    const worldDateTime = getWorldDateTimePresentation(entries[0].created_at);
    const dateLabel = worldDateTime ? ` · ${worldDateTime.label} UTC` : "";
    const fields = entries.map((entry) => {
      const title = `${escapeDiscordText(entry.fund_code, 24)} // ${escapeDiscordText(entry.entry_type, 28)} // FY${escapeDiscordText(entry.fiscal_year, 8)}`;
      const details = [
        `Amount: ${money(entry.amount)}`,
        entry.division ? `NODE: ${escapeDiscordText(entry.division, 70)}` : "",
        entry.object_code ? `OBJCODE: ${escapeDiscordText(entry.object_code, 60)}` : "",
        entry.ref_id ? `${getReferenceLabel(entry.entry_type)}: ${escapeDiscordText(entry.ref_id, 60)}` : "",
        entry.memo ? `Memo: ${escapeDiscordText(entry.memo, 150)}` : ""
      ].filter(Boolean).join("\n");
      return { name: title.slice(0, 256), value: details.slice(0, 1024), inline: false };
    });
    const embeds = chunkFieldEmbeds({
      title: "COMMAND // BUDGET LEDGER",
      continuedTitle: "COMMAND // BUDGET LEDGER CONTINUED",
      description: `${escapeDiscordText(actor.agent_name || "Unknown agent", 80)} posted ${plural(entries.length, "budget entry", "budget entries")}${dateLabel}.`,
      fields
    });

    if (!await postDiscordEmbeds(webhookUrl, embeds)) {
      return respond({ error: "Discord did not accept the notification" }, 502);
    }
  } catch (error) {
    console.error("Budget Discord notification failed", error);
    return respond({ error: "Could not send the budget notification" }, 502);
  }

  return respond({ sent: true, count: ledgerIds.length }, 200);
});
