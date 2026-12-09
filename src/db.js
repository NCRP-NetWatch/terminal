export async function unwrap(request) {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}

export const reloadIfRefused = (load) => (error) => {
  if (error.code) load().catch(console.error);
  throw error;
};

export const RELOAD_FAILED = "Saved, but the Terminal could not reload. Refresh the page to see the change.";
export const reloaded = async (...loads) => (await Promise.all(loads.filter(Boolean).map((load) => load().then(() => true, console.error)))).every(Boolean);

export const rowsIf = async (allowed, query) => allowed ? await query() ?? [] : [];
