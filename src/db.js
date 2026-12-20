import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./config.js";

export function createTerminalClient(sdk) {
  return sdk.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    global: { headers: { apikey: SUPABASE_PUBLISHABLE_KEY } }
  });
}

export async function unwrap(request) {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}

// Budget totals and pending counts need the whole ordered history, even past the API row limit.
export async function readHistory(table, columns, timestamp, ascending) {
  const page = (options) => table.select(columns, options).order(timestamp, { ascending }).order("id", { ascending });
  const { data: rows, count, error } = await page({ count: "exact" });
  if (error) throw error;
  const comparison = ascending ? "gt" : "lt";
  while (rows.length < count) {
    const last = rows.at(-1);
    if (!last) break;
    const time = last[timestamp];
    const next = await unwrap(page().or(`${timestamp}.${comparison}.${time},and(${timestamp}.eq.${time},id.${comparison}.${last.id})`));
    if (!next.length) break;
    rows.push(...next);
  }
  return rows;
}

export const reloadIfRefused = (load) => async (error) => {
  if (error.code) await load().catch(console.error);
  throw error;
};

export const RELOAD_FAILED = "Saved, but the Terminal could not reload. Refresh the page to see the change.";
export const reloaded = async (...loads) => (await Promise.all(loads.filter(Boolean).map((load) => load().then(() => true, console.error)))).every(Boolean);

export const writer = (rpc, load) => async (name, args, onResult) => {
  const result = await rpc(name, args).catch(reloadIfRefused(load));
  onResult?.(result);
  if (!await reloaded(load)) return RELOAD_FAILED;
};

export const rowsIf = async (allowed, query) => allowed ? await query() ?? [] : [];
