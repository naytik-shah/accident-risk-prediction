// Small in-memory sliding-window rate limiter (no dependency). Used for tap-to-score
// (40 taps / 10 min per visitor, TRD §4c) and the v3 auth, report and trip routes (TRD §26).

export function rateLimiter({ limit, windowMs, message, key = (req) => req.ip }) {
  const hits = new Map();

  function allowed(k) {
    const now = Date.now();
    const recent = (hits.get(k) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= limit) return false;
    recent.push(now);
    hits.set(k, recent);
    if (hits.size > 5000) hits.delete(hits.keys().next().value);
    return true;
  }

  const middleware = (req, res, next) => (allowed(key(req)) ? next() : res.status(429).json({ error: message }));
  middleware.allowed = allowed;
  return middleware;
}
