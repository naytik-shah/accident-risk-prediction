// v3 live push (TRD §25): Server-Sent Events to every open map. Small events only (a new report,
// a vote, crowd speeds); the full surface refresh stays behind the Live switch (TRD §8).
const clients = new Set();

export function addClient(res) {
  clients.add(res);
  return () => clients.delete(res);
}

export function broadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(msg);
}

export const clientCount = () => clients.size;

// Keep connections open through proxies and tunnels.
setInterval(() => {
  for (const res of clients) res.write(': ping\n\n');
}, 25 * 1000).unref();
