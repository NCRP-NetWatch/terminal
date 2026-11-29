export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

const UUID_PATTERN = /^[0-9a-f-]{36}$/i;
export const isUuid = (value) => UUID_PATTERN.test(String(value));

export function jsonResponse(body, status, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8" }
  });
}

export async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

export async function startCallerRequest(request, webhookEnvName, notConfiguredMessage) {
  const fail = (error, status) => ({ response: jsonResponse({ error }, status, corsHeaders) });
  if (request.method === "OPTIONS") return { response: new Response("ok", { headers: corsHeaders }) };
  if (request.method !== "POST") return fail("Method not allowed", 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const webhookUrl = Deno.env.get(webhookEnvName);
  if (!supabaseUrl || !anonKey || !webhookUrl) return fail(notConfiguredMessage, 500);

  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return fail("Unauthorized", 401);

  const payload = await readJson(request);
  if (payload === undefined) return fail("Invalid JSON payload", 400);

  const asCaller = { apikey: anonKey, authorization };
  return {
    payload,
    webhookUrl,
    respond: (body, status) => jsonResponse(body, status, corsHeaders),
    fetchAsCaller: (path, init = {}) => fetch(`${supabaseUrl}${path}`, { ...init, headers: { ...asCaller, ...init.headers } }),
    async getUser() {
      const response = await fetch(`${supabaseUrl}/auth/v1/user`, { headers: asCaller });
      return response.ok ? response.json() : null;
    }
  };
}
