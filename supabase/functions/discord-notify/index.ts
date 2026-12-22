import { buildEmbeds, groupDeliveries } from "./messages.js";
import { checkWebhook, postDiscordEmbeds } from "./discord.js";

const respond = (body: unknown, status = 200) => Response.json(body, { status });
const TIME_LIMIT = 50000;

async function digest(text: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function rpc(name: string, body: unknown) {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const url = Deno.env.get("SUPABASE_URL");
  if (!key || !url) throw new Error("Missing backend configuration");
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
    headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
    body: JSON.stringify(body)
  });
  if (!response.ok) throw Object.assign(new Error(`${name} answered ${response.status}`), { status: response.status });
  return response.status === 204 ? null : response.json();
}

async function deliver(webhook: string | undefined, group: { kind: string; events: unknown[] }, deadline: number) {
  if (!webhook) return "The Discord webhook is not configured.";
  if (Date.now() >= deadline) return "Not attempted before the time limit.";
  if (group.kind === "check") {
    const status = await checkWebhook(webhook);
    return status < 300 ? null : `Discord answered ${status} to the webhook check.`;
  }
  const embeds = buildEmbeds(group);
  if (!embeds.length) return null;
  const result = await postDiscordEmbeds(webhook, embeds, deadline);
  return result.status ? `Discord answered ${result.status} after ${result.sent} of ${result.messages} messages.` : null;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return respond({ error: "Method not allowed" }, 405);
  const secret = request.headers.get("x-watchtower-notify-secret");
  if (!secret) return respond({ error: "Unauthorized" }, 401);
  const proof = await digest(secret);
  const deadline = Date.now() + TIME_LIMIT;
  let rows: { id: number; kind: string; batch: number; created_at: string; event: unknown }[];
  try {
    rows = await rpc("discord_claim", { p_proof: proof });
  } catch (error) {
    const { message, status } = error as { message: string; status?: number };
    console.error("Could not claim notifications", message);
    return respond({ error: "Could not claim notifications" }, status === 403 ? 401 : 502);
  }
  const webhook = Deno.env.get("DISCORD_WEBHOOK_URL");
  const results: { id: number; ok: boolean; error: string | null }[] = [];
  for (const group of groupDeliveries(rows)) {
    const error = await deliver(webhook, group, deadline).catch((failure) => {
      console.error("Discord delivery failed", group.kind, failure.message);
      return failure instanceof TypeError ? "The notification could not be formatted." : "Discord could not be reached.";
    });
    results.push(...group.ids.map((id: number) => ({ id, ok: !error, error })));
  }
  if (results.length) await rpc("discord_settle", { p_proof: proof, p_results: results });
  const failed = results.filter((result) => !result.ok).length;
  return respond({ sent: results.length - failed, failed }, failed ? 502 : 200);
});
