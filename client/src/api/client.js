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
export const getDistricts = () => request('/districts');
export const probeAt = (lat, lng) => request(`/probe?lat=${lat.toFixed(5)}&lng=${lng.toFixed(5)}`);
export const probeAtRegion = (lat, lng, region) =>
  request(`/probe?lat=${lat.toFixed(5)}&lng=${lng.toFixed(5)}&region=${region}`);
export const getHighways = () => request('/highways');

// MMR (TRD §6 v2)
export const getMmrStatic = () => request('/mmr/static');
export const getMmrRisk = () => request('/mmr/risk');
export const refreshMmr = () => request('/mmr/refresh', { method: 'POST' });
export const getMmrSpot = (id) => request(`/mmr/spot/${encodeURIComponent(id)}`);
export const getMmrSpotHistory = (id, limit = 12) => request(`/mmr/spot/${encodeURIComponent(id)}/history?limit=${limit}`);
export const getMmrInsights = () => request('/mmr/insights');

// v3: accounts, live reports, trip sharing (TRD §21–§24). Same-origin, so the session cookie rides along.
const send = (path, method, body) =>
  request(path, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });

export const getMe = () => request('/auth/me');
export const login = (email, password) => send('/auth/login', 'POST', { email, password });
export const signup = (name, email, password) => send('/auth/signup', 'POST', { name, email, password });
export const logout = () => send('/auth/logout', 'POST');

export const getReports = () => request('/reports');
export const createReport = (report) => send('/reports', 'POST', report);
export const voteReport = (id, value) => send(`/reports/${encodeURIComponent(id)}/vote`, 'POST', { value });
export const removeReport = (id) => send(`/reports/${encodeURIComponent(id)}`, 'DELETE');

export const getTrips = () => request('/trips');
export const sendTripPings = (tripId, points) => send('/trips/ping', 'POST', { tripId, points });
export const endTrip = (tripId) => send('/trips/end', 'POST', { tripId });
export const simulateTrip = () => send('/trips/simulate', 'POST');
export const stopSimulatedTrip = () => send('/trips/simulate/stop', 'POST');
