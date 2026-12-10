import { useCallback, useEffect, useRef, useState } from 'react';
import { getReports, getTrips } from '../api/client';

/**
 * v3 live layer (TRD §25): reports and shared trips, kept current by the server's event stream.
 * New reports, votes and trip speeds arrive within a second on every open map; if the stream can't
 * connect (some networks block it) the lists are re-fetched every 30 s instead.
 * `onPatch` receives re-scored surface cells / black spots; `onNewReport` a just-posted report.
 */
export function useLive({ user, onPatch, onNewReport }) {
  const [reports, setReports] = useState([]);
  const [types, setTypes] = useState({});
  const [trips, setTrips] = useState({ dots: [], cells: [], simulating: false });
  const [version, setVersion] = useState(0); // bumps on every report change (cards re-score)
  const [connected, setConnected] = useState(false);
  const cb = useRef({ onPatch, onNewReport });
  useEffect(() => {
    cb.current = { onPatch, onNewReport };
  });

  const loadReports = useCallback(async () => {
    try {
      const r = await getReports();
      setReports(r.reports);
      setTypes(r.types);
      setVersion((v) => v + 1);
    } catch {
      // keep what we have
    }
  }, []);
  const loadTrips = useCallback(async () => {
    try {
      setTrips(await getTrips());
    } catch {
      // keep what we have
    }
  }, []);

  // Viewer-specific fields (mine, my vote, can remove) depend on who is logged in.
  useEffect(() => {
    loadReports();
    loadTrips();
  }, [user?.id, loadReports, loadTrips]);

  useEffect(() => {
    let es = null;
    let poll = null;
    const startPolling = () => {
      if (poll) return;
      poll = setInterval(() => {
        loadReports();
        loadTrips();
      }, 30 * 1000);
    };
    try {
      es = new EventSource('/api/live/stream');
      es.onopen = () => {
        setConnected(true);
        clearInterval(poll);
        poll = null;
      };
      es.onerror = () => {
        setConnected(false);
        startPolling();
      };
      const onReport = (e) => {
        loadReports();
        if (e.type === 'report:new') cb.current.onNewReport?.(JSON.parse(e.data));
      };
      es.addEventListener('report:new', onReport);
      es.addEventListener('report:update', onReport);
      es.addEventListener('report:remove', onReport);
      es.addEventListener('surface:patch', (e) => cb.current.onPatch?.(JSON.parse(e.data)));
      es.addEventListener('trips', (e) => {
        const d = JSON.parse(e.data);
        setTrips((t) => ({ ...t, ...d }));
      });
    } catch {
      startPolling();
    }
    return () => {
      es?.close();
      clearInterval(poll);
    };
  }, [loadReports, loadTrips]);

  return { reports, types, trips, version, connected, reloadReports: loadReports, reloadTrips: loadTrips };
}
