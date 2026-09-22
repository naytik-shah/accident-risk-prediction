async function request(path, options) {
  const res = await fetch(`/api${path}`, options);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Request failed (${res.status})`);
  }
  return res.json();
}

export const getHealth = () => request('/health');
export const getLatestRisk = () => request('/risk');
export const refreshRisk = () => request('/risk/refresh', { method: 'POST' });
export const getHistory = (slug, limit = 10) => request(`/risk/${slug}/history?limit=${limit}`);
export const getBoundary = () => request('/boundary');
