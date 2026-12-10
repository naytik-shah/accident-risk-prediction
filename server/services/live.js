// v3 live push (TRD §25): Server-Sent Events to every open map. Small events only (a new report,
// a vote, crowd speeds); the full surface refresh stays behind the Live switch (TRD §8).
// Every event is also kept (last 300, numbered) so a page whose connection can't stream — e.g.
// through a Cloudflare quick tunnel, which buffers event streams — can fetch them every few seconds.
const clients = new Set();
const recent = []; // { id, event, data }
let seq = 0;

export function addClient(res) {
  clients.add(res);
  res.write(`event: hello\ndata: ${JSON.stringify({ seq })}\n\n`);
  return () => clients.delete(res);
}

export function broadcast(event, data) {
  seq++;
  recent.push({ id: seq, event, data });
  if (recent.length > 300) recent.shift();
  const msg = `id: ${seq}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(msg);
}

/** Events after `since` (for the polling fallback). `reset` = too far behind, reload everything. */
export function eventsSince(since) {
  const oldest = recent[0]?.id ?? seq + 1;
  if (!Number.isFinite(since) || since < 0) return { seq, events: [], reset: true };
  return { seq, events: recent.filter((e) => e.id > since), reset: since < oldest - 1 && seq > since };
}

export const clientCount = () => clients.size;

// A named event (not a comment) so pages can tell a live stream from a stalled one.
setInterval(() => {
  for (const res of clients) res.write(`event: ping\ndata: ${seq}\n\n`);
}, 20 * 1000).unref();
