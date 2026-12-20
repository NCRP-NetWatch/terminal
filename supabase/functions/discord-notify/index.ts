import { buildEmbeds } from "./messages.js";
import { postDiscordEmbeds } from "./discord.js";

const respond = (body: unknown, status = 200) => Response.json(body, { status });

async function claim(batch: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(batch));
  const fingerprint = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const url = Deno.env.get("SUPABASE_URL");
  if (!key || !url) throw new Error("Missing backend configuration");
  const response = await fetch(`${url}/rest/v1/rpc/claim_discord_delivery`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
    headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
    body: JSON.stringify({ p_fingerprint: fingerprint })
  });
  if (!response.ok) throw new Error("Could not claim notification");
  const claimed = await response.json();
  if (typeof claimed !== "boolean") throw new Error("Invalid claim response");
  return claimed;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return respond({ error: "Method not allowed" }, 405);
  const secret = Deno.env.get("WATCHTOWER_NOTIFY_SECRET");
  if (!secret || request.headers.get("x-watchtower-notify-secret") !== secret) return respond({ error: "Unauthorized" }, 401);
  const webhook = Deno.env.get("DISCORD_WEBHOOK_URL");
  if (!webhook) return respond({ error: "Discord webhook is not configured" }, 503);

  const payload = await request.json().catch(() => null);
  if (!Array.isArray(payload?.rows) || !Number.isFinite(Date.parse(payload.at)) || Math.abs(Date.now() - Date.parse(payload.at)) > 86400000) return respond({ error: "Invalid notification batch" }, 400);
  const { at, rows } = payload;
  let embeds;
  try {
    embeds = buildEmbeds(rows, at);
  } catch {
    return respond({ error: "Invalid notification event" }, 400);
  }

  let stage = "claim";
  try {
    if (!await claim(JSON.stringify([at, rows]))) return respond({ duplicate: true });
    stage = "delivery";
    const result = await postDiscordEmbeds(webhook, embeds);
    if (!result.status) return respond(result);
    console.error("Discord declined a notification", result.status, result.sent);
    return respond(result, 502);
  } catch {
    console.error("Discord notification failed", stage);
    return respond({ error: "Notification failed", stage }, 502);
  }
});
