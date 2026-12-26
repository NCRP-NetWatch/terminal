import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./config.js";

const viewedFetch = (getView) => (url, init = {}) => {
  const view = getView();
  if (!view || !String(url).startsWith(`${SUPABASE_URL}/rest/`)) return fetch(url, init);
  const headers = new Headers(init.headers);
  headers.set("x-terminal-view", view);
  return fetch(url, { ...init, headers });
};

export function createTerminalClient(sdk, getView) {
  return sdk.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    global: { headers: { apikey: SUPABASE_PUBLISHABLE_KEY }, fetch: viewedFetch(getView) }
  });
}

export async function unwrap(request) {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}

export function createBatch(send) {
  let waiting = [];
  async function flush() {
    const calls = waiting;
    waiting = [];
    try {
      const answers = await send(calls.map(({ read }) => read));
      calls.forEach(({ resolve, reject }, index) => answers[index].error ? reject(answers[index].error) : resolve(answers[index].data));
    } catch (error) {
      for (const { reject } of calls) reject(error);
    }
  }
  return (read) => new Promise((resolve, reject) => {
    if (!waiting.length) setTimeout(flush);
    waiting.push({ read, resolve, reject });
  });
}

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

export async function sendEach(rpc, name, calls, onResult) {
  let saved = 0;
  try {
    for (const args of calls) {
      const result = await rpc(name, args);
      saved += 1;
      onResult?.(result, args);
    }
  } catch (error) {
    throw saved ? Object.assign(new Error(`${saved} of ${calls.length} saved. ${error.message}`), { code: error.code ?? "PARTIAL", saved }) : error;
  }
}

export const writer = (rpc, load) => async (name, args, onResult) => {
  await sendEach(rpc, name, [args].flat(), onResult).catch(reloadIfRefused(load));
  if (!await reloaded(load)) return RELOAD_FAILED;
};

export const rowsIf = async (allowed, query) => allowed ? await query() ?? [] : [];
