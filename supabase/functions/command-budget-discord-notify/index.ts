import { chunkFieldEmbeds, escapeDiscordText, postDiscordEmbeds } from "../_shared/discord.js";
import { isUuid, startCallerRequest } from "../_shared/http.js";
import { getWorldDateTimePresentation } from "../../../src/rules/dates.js";
import { formatCents, plural } from "../../../src/rules/format.js";
import { MAX_LEDGER_BATCH, getEntryLabel, getReferenceLabel, ledgerMemo } from "../../../src/rules/budget.js";

type LedgerEntry = {
  fiscal_year: number;
  fund_code: string;
  division: string | null;
  object_code: string | null;
  ref_id: string | null;
  entry_type: string;
  amount: number;
  memo: string | null;
  created_at: string;
};

Deno.serve(async (request) => {
  const context = await startCallerRequest(request, "COMMAND_BUDGET_DISCORD_WEBHOOK_URL", "Budget notification is not configured");
  if (context.response) return context.response;
  const { payload, webhookUrl, respond, fetchAsCaller, getUser } = context;

  const ledgerIds = Array.isArray(payload?.ledger_ids)
    ? [...new Set(payload.ledger_ids.map((id: unknown) => String(id)))]
    : [];
  if (ledgerIds.length < 1 || ledgerIds.length > MAX_LEDGER_BATCH || !ledgerIds.every(isUuid)) {
    return respond({ error: `Expected between 1 and ${MAX_LEDGER_BATCH} valid ledger IDs` }, 400);
  }

  try {
    const user = await getUser();
    if (!user) return respond({ error: "Unauthorized" }, 401);

    const accessResponse = await fetchAsCaller("/rest/v1/rpc/my_access");
    if (!accessResponse.ok) throw new Error("Could not verify FINANCE authority");
    const actor = await accessResponse.json();
    if (!actor?.capabilities?.includes("budget.manage")) {
      return respond({ error: "FINANCE authority required" }, 403);
    }

    const ledgerQuery = new URLSearchParams({
      id: `in.(${ledgerIds.join(",")})`,
      recorded_by: `eq.${user.id}`,
      select: "fiscal_year,fund_code,division,object_code,ref_id,entry_type,amount,memo,created_at",
      order: "created_at.asc"
    });
    const ledgerResponse = await fetchAsCaller(`/rest/v1/command_budget_ledger?${ledgerQuery}`);
    if (!ledgerResponse.ok) throw new Error(`Ledger lookup failed (${ledgerResponse.status})`);
    const entries = await ledgerResponse.json() as LedgerEntry[];
    if (entries.length !== ledgerIds.length) {
      return respond({ error: "Posted ledger entries could not be confirmed" }, 409);
    }

    const worldDateTime = getWorldDateTimePresentation(entries[0].created_at);
    const dateLabel = worldDateTime ? ` · ${worldDateTime.label}` : "";
    const reasonLength = Math.min(150, Math.floor(2200 / entries.length));
    const fields = entries.map((entry) => {
      const memo = ledgerMemo(entry);
      const title = `${escapeDiscordText(entry.fund_code, 24)} // ${escapeDiscordText(getEntryLabel(entry), 28)} // FY ${escapeDiscordText(entry.fiscal_year, 8)}`;
      const details = [
        `Amount: ${formatCents(entry.amount)}`,
        entry.division ? `NODE: ${escapeDiscordText(entry.division, 70)}` : "",
        entry.object_code ? `OBJCODE: ${escapeDiscordText(entry.object_code, 60)}` : "",
        entry.ref_id ? `${getReferenceLabel(entry.entry_type)}: ${escapeDiscordText(entry.ref_id, 60)}` : "",
        memo ? `Reason: ${escapeDiscordText(memo, reasonLength)}` : ""
      ].filter(Boolean).join("\n");
      return { name: title, value: details };
    });
    const embeds = chunkFieldEmbeds({
      title: "COMMAND // BUDGET LEDGER",
      description: `${escapeDiscordText(actor.agent_name || "Unknown agent", 80)} posted ${plural(entries.length, "ledger entry", "ledger entries")}${dateLabel}.`,
      fields
    });

    if (!await postDiscordEmbeds(webhookUrl, embeds)) {
      return respond({ error: "Discord did not accept the notification" }, 502);
    }
  } catch (error) {
    console.error("Budget Discord notification failed", error);
    return respond({ error: "Could not send the budget notification" }, 502);
  }

  return respond({ sent: true }, 200);
});
