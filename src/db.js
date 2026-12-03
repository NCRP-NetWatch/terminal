export async function unwrap(request) {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}

export const reloadIfRefused = (load) => (error) => {
  if (error.code) load().catch(console.error);
  throw error;
};

export const firstRow = (data) => Array.isArray(data) ? data[0] : data;
