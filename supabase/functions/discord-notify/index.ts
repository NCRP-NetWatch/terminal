import { buildEmbeds } from "./messages.js";
import { postDiscordEmbeds } from "./discord.js";

const WEBHOOKS: Record<string, string> = {
  trace: "DISCORD_WEBHOOK_URL",
  access: "ACCESS_CHANGE_DISCORD_WEBHOOK_URL",
  budget: "COMMAND_BUDGET_DISCORD_WEBHOOK_URL",
  depot: "DEPOT_DISCORD_WEBHOOK_URL",
  schoolhouse: "SCHOOLHOUSE_DISCORD_WEBHOOK_URL",
  callbox: "CALLBOX_DISCORD_WEBHOOK_URL"
};

const respond = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8" } });

Deno.serve(async (request) => {
  if (request.method !== "POST") return respond({ error: "Method not allowed" }, 405);
  const secret = Deno.env.get("WATCHTOWER_NOTIFY_SECRET");
  if (!secret || request.headers.get("x-watchtower-notify-secret") !== secret) return respond({ error: "Unauthorized" }, 401);

  const payload = await request.json().catch(() => null);
  const webhookName = Object.hasOwn(WEBHOOKS, payload?.channel) ? WEBHOOKS[payload.channel] : "";
  if (!webhookName || !Array.isArray(payload.rows)) return respond({ error: "Invalid notification payload" }, 400);
  const webhookUrl = Deno.env.get(webhookName);
  if (!webhookUrl) return respond({ skipped: `${webhookName} is not set` }, 200);

  try {
    const embeds = buildEmbeds(payload.channel, payload.rows, payload.at);
    if (embeds.length && !await postDiscordEmbeds(webhookUrl, embeds)) return respond({ error: "Discord did not accept the notification" }, 502);
  } catch (error) {
    console.error(`Discord ${payload.channel} notification failed`, error);
    return respond({ error: "Could not send the notification" }, 502);
  }
  return respond({ sent: true }, 200);
});
