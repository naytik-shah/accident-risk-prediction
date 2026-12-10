import { useCallback, useEffect, useRef, useState } from 'react';
import { getHealth, getMmrRisk, getMmrStatic, refreshMmr } from '../api/client';
import { LIVE_INTERVAL_MS } from './useRiskData';

/** MMR data: static layers once, live scores on load / refresh / demo-mode interval (TRD §8, §19). */
export function useMmrData() {
  const [stat, setStat] = useState(null);
  const [risk, setRisk] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [health, setHealth] = useState(null);
  const [live, setLive] = useState(false);
  const [nextRefreshAt, setNextRefreshAt] = useState(null);
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setRefreshing(true);
    try {
      const [r, h] = await Promise.all([refreshMmr(), getHealth().catch(() => null)]);
      setRisk(r);
      setHealth(h);
      setError(null);
    } catch (err) {
      setError(err.message);
      getHealth().then(setHealth).catch(() => setHealth(null));
    } finally {
      busy.current = false;
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    getMmrStatic().then(setStat).catch((err) => setError(err.message));
    getMmrRisk()
      .then((r) => setRisk((cur) => cur ?? r))
      .catch(() => {})
      .finally(() => refresh());
  }, [refresh]);

  useEffect(() => {
    if (!live) {
      setNextRefreshAt(null);
      return undefined;
    }
    setNextRefreshAt(Date.now() + LIVE_INTERVAL_MS);
    const id = setInterval(() => {
      refresh();
      setNextRefreshAt(Date.now() + LIVE_INTERVAL_MS);
    }, LIVE_INTERVAL_MS);
    return () => clearInterval(id);
  }, [live, refresh]);

  // v3 (TRD §25): a live report or trip re-scored some cells / black spots; merge them in place.
  const applyPatch = useCallback((patch) => {
    setRisk((r) => {
      if (!r) return r;
      const scores = r.scores ? [...r.scores] : r.scores;
      if (scores) for (const [i, s] of patch.scores ?? []) scores[i] = s;
      return { ...r, scores, blackspots: { ...r.blackspots, ...(patch.blackspots ?? {}) } };
    });
  }, []);

  return { stat, risk, updatedAt: risk?.updatedAt, refreshing, error, health, live, setLive, nextRefreshAt, refresh, applyPatch };
}
