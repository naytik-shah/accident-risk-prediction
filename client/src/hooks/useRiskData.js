import { useCallback, useEffect, useRef, useState } from 'react';
import { getHealth, getLatestRisk, refreshRisk } from '../api/client';

export const LIVE_INTERVAL_MS = 3 * 60 * 1000; // TRD §8: 2–3 min while demo mode is on

export function useRiskData() {
  const [items, setItems] = useState([]);
  const [grid, setGrid] = useState([]);
  const [updatedAt, setUpdatedAt] = useState(null);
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
      const [data, h] = await Promise.all([refreshRisk(), getHealth().catch(() => null)]);
      setItems(data.items);
      setGrid((cur) => (data.grid?.length ? data.grid : cur)); // an empty reply never wipes the surface
      setUpdatedAt(data.updatedAt);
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

  // Load: show the last stored snapshots instantly, then fetch live once (TRD §8, toggle OFF).
  useEffect(() => {
    getLatestRisk()
      .then((d) => {
        if (d.items.some((i) => i.snapshot)) {
          setItems((cur) => (cur.length ? cur : d.items));
          setGrid((cur) => (cur.length ? cur : d.grid ?? []));
        }
      })
      .catch(() => {});
    refresh();
  }, [refresh]);

  // Demo mode ON: re-fetch + recompute on an interval.
  useEffect(() => {
    if (!live) {
      setNextRefreshAt(null);
      return;
    }
    setNextRefreshAt(Date.now() + LIVE_INTERVAL_MS);
    const id = setInterval(() => {
      refresh();
      setNextRefreshAt(Date.now() + LIVE_INTERVAL_MS);
    }, LIVE_INTERVAL_MS);
    return () => clearInterval(id);
  }, [live, refresh]);

  return { items, grid, updatedAt, refreshing, error, health, live, setLive, nextRefreshAt, refresh };
}
