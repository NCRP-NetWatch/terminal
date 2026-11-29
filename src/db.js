export async function unwrap(request) {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}

export const firstRow = (data) => Array.isArray(data) ? data[0] : data;
