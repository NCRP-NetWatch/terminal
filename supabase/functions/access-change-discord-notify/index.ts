import { DISCORD_EMBED_COLOR, escapeDiscordText, postDiscordEmbeds } from "../_shared/discord.js";
import { isUuid, startCallerRequest } from "../_shared/http.js";

const CHANGES: Record<string, { title: string; noun: string; empty: string }> = {
  RANK: { title: "LIBRARY // RANK CHANGE", noun: "", empty: "Unassigned" },
  FLAGS: { title: "LIBRARY // FLAG CHANGE", noun: "'s flags", empty: "no flags" },
  NAME: { title: "LIBRARY // NAME CHANGE", noun: "", empty: "Unnamed agent" }
};

Deno.serve(async (request) => {
  const context = await startCallerRequest(request, "ACCESS_CHANGE_DISCORD_WEBHOOK_URL", "Access notification is not configured");
  if (context.response) return context.response;
  const { payload, webhookUrl, respond, fetchAsCaller, getUser } = context;

  const logId = String(payload?.log_id ?? "");
  if (!isUuid(logId)) return respond({ error: "Invalid access log entry" }, 400);

  try {
    const user = await getUser();
    if (!user) return respond({ error: "Unauthorized" }, 401);

    const query = new URLSearchParams({
      id: `eq.${logId}`,
      select: "change,actor_id,old_value,new_value,actor:profiles!access_log_actor_id_fkey(agent_name),target:profiles!access_log_target_id_fkey(agent_name)"
    });
    const logResponse = await fetchAsCaller(`/rest/v1/access_log?${query}`);
    if (!logResponse.ok) throw new Error(`Access log lookup failed (${logResponse.status})`);
    const entry = (await logResponse.json())[0];
    const change = CHANGES[entry?.change];
    if (!change || entry.actor_id !== user.id) {
      return respond({ error: "Access change could not be confirmed" }, 409);
    }

    const bold = (value: unknown, empty: string) => `**${escapeDiscordText(value || empty)}**`;
    const actor = bold(entry.actor?.agent_name, "Unknown agent");
    const sent = await postDiscordEmbeds(webhookUrl, [{
      title: change.title,
      description: entry.change === "NAME"
        ? `${actor} renamed ${bold(entry.old_value, change.empty)} to ${bold(entry.new_value, change.empty)}.`
        : `${actor} changed ${bold(entry.target?.agent_name, "Unnamed agent")}${change.noun} from ${bold(entry.old_value, change.empty)} to ${bold(entry.new_value, change.empty)}.`,
      color: DISCORD_EMBED_COLOR
    }]);
    if (!sent) return respond({ error: "Discord did not accept the notification" }, 502);
  } catch (error) {
    console.error("Access Discord notification failed", error);
    return respond({ error: "Could not send the access notification" }, 502);
  }

  return respond({ sent: true }, 200);
});
