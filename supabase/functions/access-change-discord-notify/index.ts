import { DISCORD_EMBED_COLOR, escapeDiscordText, postDiscordEmbeds } from "../_shared/discord.js";
import { isUuid, startCallerRequest } from "../_shared/http.js";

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
    if (!entry || entry.change !== "RANK" || entry.actor_id !== user.id) {
      return respond({ error: "Rank change could not be confirmed" }, 409);
    }

    const sent = await postDiscordEmbeds(webhookUrl, [{
      title: "LIBRARY // RANK CHANGE",
      description: `**${escapeDiscordText(entry.actor?.agent_name || "Unknown agent")}** changed **${escapeDiscordText(entry.target?.agent_name || "Unnamed agent")}** from **${escapeDiscordText(entry.old_value || "Unassigned")}** to **${escapeDiscordText(entry.new_value || "Unassigned")}**.`,
      color: DISCORD_EMBED_COLOR
    }]);
    if (!sent) return respond({ error: "Discord did not accept the notification" }, 502);
  } catch (error) {
    console.error("Access Discord notification failed", error);
    return respond({ error: "Could not send the access notification" }, 502);
  }

  return respond({ sent: true }, 200);
});
