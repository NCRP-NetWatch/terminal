import { escapeDiscordText } from "../_shared/discord.js";
import { corsHeaders, jsonResponse } from "../_shared/http.js";

// Announces a rank change that the caller just made. The change is read back from
// public.access_log with the caller's own token, so RLS decides what they may announce.
Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405, corsHeaders);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const discordWebhookUrl = Deno.env.get("ACCESS_CHANGE_DISCORD_WEBHOOK_URL");
  if (!supabaseUrl || !anonKey || !discordWebhookUrl) {
    return jsonResponse({ error: "Access notification is not configured" }, 500, corsHeaders);
  }

  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return jsonResponse({ error: "Unauthorized" }, 401, corsHeaders);

  let payload: { log_id?: unknown };
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON payload" }, 400, corsHeaders);
  }
  const logId = String(payload?.log_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(logId)) return jsonResponse({ error: "Invalid access log entry" }, 400, corsHeaders);

  const asCaller = { apikey: anonKey, authorization };
  try {
    const userResponse = await fetch(`${supabaseUrl}/auth/v1/user`, { headers: asCaller });
    if (!userResponse.ok) return jsonResponse({ error: "Unauthorized" }, 401, corsHeaders);
    const user = await userResponse.json();

    const query = new URLSearchParams({
      id: `eq.${logId}`,
      select: "change,actor_id,old_value,new_value,actor:profiles!access_log_actor_id_fkey(agent_name),target:profiles!access_log_target_id_fkey(agent_name)"
    });
    const logResponse = await fetch(`${supabaseUrl}/rest/v1/access_log?${query}`, { headers: asCaller });
    if (!logResponse.ok) throw new Error(`Access log lookup failed (${logResponse.status})`);
    const entry = (await logResponse.json())[0];
    if (!entry || entry.change !== "RANK" || entry.actor_id !== user.id) {
      return jsonResponse({ error: "Rank change could not be confirmed" }, 409, corsHeaders);
    }

    const discordResponse = await fetch(discordWebhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        embeds: [{
          title: "LIBRARY // RANK CHANGE",
          description: `**${escapeDiscordText(entry.actor?.agent_name || "Unknown agent")}** changed **${escapeDiscordText(entry.target?.agent_name || "Unnamed agent")}** from **${escapeDiscordText(entry.old_value || "Unassigned")}** to **${escapeDiscordText(entry.new_value)}**.`,
          color: 0x00dbe8
        }],
        allowed_mentions: { parse: [] }
      })
    });
    if (!discordResponse.ok) return jsonResponse({ error: "Discord did not accept the notification" }, 502, corsHeaders);
  } catch (error) {
    console.error("Access change notification failed", error);
    return jsonResponse({ error: "Could not send the access notification" }, 502, corsHeaders);
  }

  return jsonResponse({ sent: true }, 200, corsHeaders);
});
