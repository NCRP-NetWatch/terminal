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
export const reloaded = (load) => load().then(() => true, console.error);

export async function notifyDiscord(client, name, body) {
  const { error } = await client.functions.invoke(name, { body });
  if (error) console.error(`${name} failed`, error);
  return !error;
}
